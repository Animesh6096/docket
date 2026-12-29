"""The REST API: sessions, uploads, corrections and what it refuses."""

import csv
import io
import re
import uuid

import openpyxl
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text
from sqlmodel import Session

from app.auth import ensure_admin
from app.config import settings
from app.main import app
from app.models import Section
from tests.conftest import drain, invoices, process, upload

PRIVATE = [
    (
        method.upper(),
        re.sub(r"\{(\w+)\}", lambda m: "1" if m[1] in ("number", "invoice_id") else str(uuid.uuid4()), path),
    )
    for path, methods in app.openapi()["paths"].items()
    for method in methods
    if path not in ("/api/login", "/api/logout", "/api/health")
]


@pytest.mark.parametrize(("method", "path"), PRIVATE)
def test_everything_but_the_door_needs_a_session(visitor: TestClient, method: str, path: str):
    assert visitor.request(method, path).status_code == 401


def test_wrong_passwords_are_slowed_down(visitor: TestClient):
    body = {"email": settings.admin_email, "password": "wrong"}
    assert {visitor.post("/api/login", json=body).status_code for _ in range(10)} == {401}
    right = body | {"password": settings.admin_password}
    assert visitor.post("/api/login", json=right).status_code == 429


def test_signing_out_and_forged_cookies(client: TestClient):
    assert client.get("/api/me").json()["extractor"] == "built-in rules"
    client.post("/api/logout")
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Cookie": "session=eyJlbWFpbCI6ImEifQ==.x.y"}).status_code == 401


ANA = {"email": " Ana@Example.com ", "password": "a-password-for-ana"}


def test_an_admin_adds_and_removes_people(client: TestClient):
    ana = client.post("/api/people", json=ANA).json()
    assert ana["email"] == "ana@example.com" and ana["role"] == "reviewer"
    assert client.post("/api/people", json=ANA).status_code == 409
    for wrong in ({"password": "short"}, {"email": "not an address"}, {"role": "owner"}):
        assert client.post("/api/people", json=ANA | {"email": "ben@example.com"} | wrong).status_code == 422
    assert [p["email"] for p in client.get("/api/people").json()] == ["ana@example.com", settings.admin_email]
    assert "password" not in client.get("/api/people").text

    with TestClient(app) as hers:
        assert hers.post("/api/login", json=ANA).json()["role"] == "reviewer"
        assert hers.get("/api/documents").status_code == 200
        assert client.delete(f"/api/people/{ana['id']}").status_code == 204
        assert hers.get("/api/documents").status_code == 401, "a removed account is out at once"
        assert client.post("/api/people", json=ANA).status_code == 201
        assert hers.get("/api/documents").status_code == 401, "and an old session does not open a new account"


def test_a_reviewer_cannot_manage_people_or_delete(client: TestClient, pdf):
    (document,) = process(client, pdf())
    ana = client.post("/api/people", json=ANA).json()
    with TestClient(app) as hers:
        hers.post("/api/login", json=ANA)
        (invoice,) = invoices(hers, document)
        assert hers.patch(f"/api/invoices/{invoice['id']}", json={"approved": True}).status_code == 200
        refused = [
            hers.get("/api/people"),
            hers.post("/api/people", json=ANA | {"email": "ben@example.com", "role": "admin"}),
            hers.delete(f"/api/people/{ana['id']}"),
            hers.get("/api/deletions"),
            hers.delete(f"/api/documents/{document['id']}"),
        ]
    assert {response.status_code for response in refused} == {403}
    assert client.get(f"/api/documents/{document['id']}").json()["history"][-1]["actor"] == "ana@example.com"


def test_an_admin_is_always_left(client: TestClient):
    (me,) = client.get("/api/people").json()
    assert client.delete(f"/api/people/{me['id']}").status_code == 409
    assert client.delete("/api/people/0").status_code == 404
    client.post("/api/people", json=ANA | {"role": "admin"})
    client.post("/api/login", json=ANA)
    assert client.delete(f"/api/people/{me['id']}").status_code == 204
    ensure_admin()  # as every start does
    assert [p["email"] for p in client.get("/api/people").json()] == ["ana@example.com"]


def test_security_headers_and_cookie_flags(visitor: TestClient):
    body = {"email": settings.admin_email, "password": settings.admin_password}
    response = visitor.post("/api/login", json=body)
    assert "default-src 'self'" in response.headers["content-security-policy"]
    assert "httponly" in response.headers["set-cookie"].lower() and "samesite=lax" in response.headers["set-cookie"]


def test_each_file_is_judged_on_its_own(client: TestClient, session: Session, pdf, tmp_path):
    (tmp_path / "bad.exe").write_bytes(b"MZ")
    good = pdf()
    first, bad = upload(client, good, tmp_path / "bad.exe")
    assert first["document"]["status"] == "queued" and "Unsupported" in bad["error"]
    (again,) = upload(client, good)
    assert again["already_known"] and again["document"]["id"] == first["document"]["id"]
    assert session.exec(text("SELECT count(*) FROM procrastinate_jobs")).scalar() == 1  # and it is not run twice


def test_a_file_name_cannot_leave_the_folder(client: TestClient, pdf):
    files = [("files", ("../../etc/passwd.pdf", pdf().read_bytes()))]
    document = client.post("/api/documents", files=files).json()[0]["document"]
    assert document["name"] == "passwd.pdf"
    assert {p.name for p in settings.data_dir.iterdir()} <= {"files", "invoice.pdf"}


def test_a_file_that_is_too_large_is_refused(client: TestClient, pdf, monkeypatch):
    monkeypatch.setattr(settings, "max_file_mb", 0)
    assert "larger than" in upload(client, pdf())[0]["error"]


def test_correcting_a_value_reruns_the_checks_and_is_recorded(client: TestClient, pdf):
    (document,) = process(client, pdf(total=1))
    (invoice,) = invoices(client, document)
    waiting = client.get("/api/documents?needs_review=true").json()
    assert [d["id"] for d in waiting["items"]] == [document["id"]]
    assert (waiting["to_check"], waiting["failed"]) == (1, 0)
    assert invoice["needs_review"] and "total_mismatch" in [i["code"] for i in invoice["issues"]]
    total = f"{float(invoice['subtotal']) + float(invoice['tax']):.2f}"
    fixed = client.patch(f"/api/invoices/{invoice['id']}", json={"total": total}).json()
    assert fixed["total"] == total and not fixed["needs_review"] and fixed["issues"] == []
    event = client.get(f"/api/documents/{document['id']}").json()["history"][-1]
    assert event["kind"] == "corrected" and event["actor"] == settings.admin_email
    assert event["detail"] == {"total": {"from": invoice["total"], "to": total}}


def test_approving_keeps_the_issues_but_ends_the_review(client: TestClient, pdf):
    (document,) = process(client, pdf(total=1))
    (invoice,) = invoices(client, document)
    approved = client.patch(f"/api/invoices/{invoice['id']}", json={"approved": True}).json()
    assert client.get("/api/documents?needs_review=true").json()["total"] == 0
    assert approved["reviewed_at"] and not approved["needs_review"] and approved["issues"]
    answer = client.post(f"/api/documents/{document['id']}/reprocess")
    assert answer.status_code == 409 and "lose their work" in answer.json()["detail"]


@pytest.mark.parametrize("body", [{"total": "12,50"}, {"currency": "euro"}, {"invoice_date": "31/12/2024"}])
def test_values_that_make_no_sense_are_refused(client: TestClient, pdf, body: dict):
    (document,) = process(client, pdf())
    (invoice,) = invoices(client, document)
    assert client.patch(f"/api/invoices/{invoice['id']}", json=body).status_code == 422


def test_filters(client: TestClient, pdf):
    process(client, pdf("a.pdf", supplier_name="100% Paper"), pdf("b.pdf", seed=2, supplier_name="Bolt"))

    def total(**params) -> int:
        return client.get("/api/invoices", params=params).json()["total"]

    assert total() == 2 and total(supplier="bolt") == 1 and total(supplier="100%") == 1
    assert total(supplier="%") == 1 and total(supplier="_") == 0  # a wildcard typed by a person is just a character
    assert total(min_total=10**9) == 0 and total(currency="gbp") == 2 and total(date_from="2030-01-01") == 0


def test_export_as_excel_and_csv(client: TestClient, pdf):
    first, _ = process(client, pdf("a.pdf"), pdf("b.pdf", seed=2, supplier_name="Bolt"))
    (invoice,) = invoices(client, first)
    trap = '=HYPERLINK("http://example.com","দোকান")'
    client.patch(f"/api/invoices/{invoice['id']}", json={"supplier_name": trap, "total": "1.50"})

    def export(**params) -> bytes:
        response = client.get("/api/invoices/export", params=params)
        assert response.status_code == 200 and "attachment" in response.headers["content-disposition"]
        return response.content

    book = openpyxl.load_workbook(io.BytesIO(export(document_id=first["id"])))
    head, row = ([cell.value for cell in line] for line in book["Invoices"].iter_rows())
    found = dict(zip(head, row, strict=True))
    assert found["Supplier name"] == trap and found["Total"] == 1.5 and found["Status"] == "Needs review"
    assert "not 1.50" in found["Problems"] and all(cell.data_type != "f" for cell in book["Invoices"][2])
    assert book["Line items"].max_row == 1 + len(invoice["line_items"])

    text = export(format="csv").decode("utf-8")
    rows = list(csv.DictReader(io.StringIO(text.removeprefix("\ufeff"))))
    assert text[0] == "\ufeff" and [r["Supplier name"] for r in rows] == [
        "Bolt",
        "'" + trap,
    ]
    assert len(export(format="csv", supplier="bolt").splitlines()) == 2
    assert client.get("/api/invoices/export", params={"format": "exe"}).status_code == 422


def test_page_text_and_image(client: TestClient, pdf):
    (document,) = process(client, pdf())
    path = f"/api/documents/{document['id']}/pages"
    assert client.get(f"{path}/1").json()["source"] == "text"
    assert client.get(f"{path}/1/image").headers["content-type"] == "image/webp"
    small = client.get(f"{path}/1/image?width=160").content
    assert Image.open(io.BytesIO(small)).width == 160
    assert client.get(f"{path}/1/image?width=9999").status_code == 422
    assert client.get(f"{path}/2").status_code == client.get(f"{path}/2/image").status_code == 404


def test_the_tokens_of_a_document_are_added_up(client: TestClient, session: Session, pdf):
    (document,) = process(client, pdf())
    assert document["usage"] == []  # the built-in rules use none
    for page, model in enumerate(("one", "one", "two"), start=2):
        usage = {"model": model, "input_tokens": 1000, "output_tokens": page}
        session.add(Section(document_id=document["id"], first_page=page, last_page=page, usage=usage))
    session.commit()
    usage = client.get(f"/api/documents/{document['id']}").json()["usage"]
    assert sorted(tuple(row.values()) for row in usage) == [("one", 2000, 5), ("two", 1000, 4)]


def test_a_document_cannot_be_reprocessed_compared_or_deleted_while_it_runs(client: TestClient, pdf):
    (item,) = upload(client, pdf())
    key = item["document"]["id"]
    assert client.post(f"/api/documents/{key}/reprocess").status_code == 409
    assert client.get("/api/compare", params={"left": key, "right": key}).status_code == 409
    assert client.delete(f"/api/documents/{key}").status_code == 409
    assert client.get("/api/deletions").json()["total"] == 0  # refused, so not on record
    drain()
    assert client.get(f"/api/documents/{key}").json()["status"] == "done"
