"""Files through the real queue and database, including everything that can go wrong on the way."""

import asyncio
import hashlib
import json
from pathlib import Path
from unittest.mock import Mock

from sqlalchemy import text
from sqlmodel import Session

from app import tasks
from app.search import Filters, search
from evals.samples import LEDGER
from tests.conftest import drain, invoices, process, upload


def test_every_file_type_from_upload_to_invoice(client, samples: Path):
    names = [
        "digital-01.pdf",
        "scan-clean-00.jpg",
        "scan-clean-01.png",
        "scan-clean-02.tiff",
        "register-0.xlsx",
        "register-1.xls",
        "register-2.csv",
    ]  # noqa: E501
    labels = json.loads((samples / "labels.json").read_text())
    for name, document in zip(names, process(client, *(samples / n for n in names)), strict=True):
        assert document["status"] == "done", document
        found = {i["invoice_number"]: i["total"] for i in invoices(client, document)}
        assert {i["invoice_number"] for i in labels[name]["invoices"]} == set(found), name


def test_a_bundle_is_split_and_covers_are_left_out(client, samples: Path):
    (document,) = process(client, samples / "bundle-0.pdf")
    found = invoices(client, document)
    assert document["invoices"] == 8 and found[0]["first_page"] == 2  # page 1 is a cover letter
    assert [e["kind"] for e in document["history"]] == ["uploaded", "opened", "split", "finished"]
    with Session(tasks.engine) as session:  # as if the last invoice had finished first
        session.exec(text("UPDATE invoices SET first_page = 100 - first_page"))
        session.commit()
    assert [i["id"] for i in invoices(client, document)] == [i["id"] for i in reversed(found)]


def test_broken_files_fail_alone(client, samples: Path):
    locked, good = process(client, samples / "broken-locked.pdf", samples / "digital-02.pdf")
    assert locked["status"] == "failed" and "password" in locked["error"]
    assert good["status"] == "done" and good["invoices"] == 1


def test_a_second_copy_is_flagged_but_a_ledger_row_is_not(client, samples: Path):
    first, again, ledger = process(client, samples / "digital-01.pdf", samples / "resent.jpg", samples / "ledger.xlsx")
    codes = [[issue["code"] for issue in invoices(client, d)[0]["issues"]] for d in (first, again)]
    assert "duplicate" not in codes[0] and "duplicate" in codes[1]
    assert not any(issue["code"] == "duplicate" for i in invoices(client, ledger) for issue in i["issues"])


def test_a_deleted_document_leaves_nothing_behind(client, session: Session, samples: Path):
    first, again = process(client, samples / "digital-01.pdf", samples / "resent.jpg")
    file = tasks.settings.data_dir / "files" / hashlib.sha256((samples / "digital-01.pdf").read_bytes()).hexdigest()
    (copy,) = invoices(client, again)
    assert "duplicate" in [issue["code"] for issue in copy["issues"]]
    client.patch(f"/api/invoices/{copy['id']}", json={"approved": True})
    assert file.exists() and client.delete(f"/api/documents/{first['id']}").status_code == 204
    assert not file.exists() and client.get(f"/api/documents/{first['id']}").status_code == 404
    for table in ("pages", "sections", "invoices", "issues", "events"):
        left = session.exec(text(f"SELECT count(*) FROM {table} WHERE document_id = '{first['id']}'")).scalar()
        assert left == 0, table
    (note,) = client.get("/api/deletions").json()["items"]  # but who did it stays known
    assert (note["document_name"], note["invoices"], note["actor"]) == ("digital-01.pdf", 1, tasks.settings.admin_email)
    (copy,) = invoices(client, again)  # its note named the deleted file, and it is the only one now
    assert "duplicate" not in [issue["code"] for issue in copy["issues"]] and copy["reviewed_at"]
    (back,) = process(client, samples / "digital-01.pdf")
    assert back["status"] == "done" and back["id"] != first["id"]


def test_pdf_against_excel(client, samples: Path):
    left, right = process(client, samples / "bundle-0.pdf", samples / "ledger.xlsx")
    pairs = client.get("/api/compare", params={"left": left["id"], "right": right["id"]}).json()
    assert {kind: sum(p["result"] == kind for p in pairs) for kind in LEDGER} == LEDGER
    fields = {d["field"] for p in pairs for d in p["differences"]}
    assert fields == {"total", "invoice_date"}


def test_one_bad_page_costs_only_itself_and_can_be_read_again(client, samples: Path, monkeypatch):
    real = tasks.read_pages
    broken = lambda *args: (  # noqa: E731
        (page.number, "Page 3 could not be read.") if page.number == 3 else page for page in real(*args)
    )
    monkeypatch.setattr(tasks, "read_pages", broken)
    (document,) = process(client, samples / "bundle-0.pdf")
    assert document["status"] == "done" and document["problems"][0]["code"] == "page_failed"
    monkeypatch.setattr(tasks, "read_pages", real)
    assert client.post(f"/api/documents/{document['id']}/reprocess").status_code == 202
    drain()
    document = client.get(f"/api/documents/{document['id']}").json()
    assert document["status"] == "done" and document["problems"] == [] and document["invoices"] == 8


def test_a_failing_model_is_retried_then_reported_then_recovered(client, session: Session, pdf, monkeypatch):
    real, fail = tasks.extract, Mock(side_effect=type("Busy", (Exception,), {"code": 429}))
    monkeypatch.setattr(tasks, "extract", fail)
    (item,) = upload(client, pdf())
    for _ in range(tasks.RETRIES + 1):
        drain()
        session.exec(text("UPDATE procrastinate_jobs SET scheduled_at = NULL WHERE status = 'todo'"))  # skip the wait
        session.commit()
    path = f"/api/documents/{item['document']['id']}"
    document = client.get(path).json()
    assert fail.call_count == tasks.RETRIES + 1
    assert "quota is used up" in document["problems"][0]["message"]
    monkeypatch.setattr(tasks, "extract", real)
    client.post(f"{path}/reprocess")
    drain()
    assert client.get(path).json()["problems"] == [] and client.get(path).json()["invoices"] == 1


def test_running_a_step_twice_changes_nothing(client, session: Session, pdf):
    (document,) = process(client, pdf())
    before = [i | {"id": 0} for i in invoices(client, document)]
    with session.begin():
        tasks.enqueue(session, tasks.extract_section, document["id"], first=1, last=1)
    drain()
    assert [i | {"id": 0} for i in invoices(client, document)] == before


def test_jobs_of_a_crashed_worker_are_picked_up(client, session: Session, pdf):
    upload(client, pdf())
    session.exec(text("INSERT INTO procrastinate_workers (last_heartbeat) VALUES (now() - interval '1 hour')"))
    session.exec(
        text("UPDATE procrastinate_jobs SET status='doing', worker_id=(SELECT max(id) FROM procrastinate_workers)")
    )
    session.commit()

    async def rescue() -> None:
        async with tasks.queue.open_async():
            await tasks.rescue_stalled_jobs.func(Mock(app=tasks.queue), 0)

    asyncio.run(rescue())
    drain()
    assert client.get("/api/documents").json()["items"][0]["status"] == "done"


def test_a_document_without_invoices_says_so(client, tmp_path: Path):
    path = tmp_path / "notes.csv"
    path.write_text("Name,Birthday\nAnn,May\n")
    (document,) = process(client, path)
    assert document["status"] == "done" and document["problems"][0]["code"] == "no_invoice"


def test_bangladeshi_files_from_upload_to_search_and_cross_check(client, session: Session, tmp_path: Path):
    challan, ledger = Path(__file__).parent / "files" / "challan.pdf", tmp_path / "ledger.csv"
    ledger.write_text('চালান নং,তারিখ,সরবরাহকারী,ক্রেতা,সর্বমোট (টাকা)\nINV-68168,০৬/০৭/২০২৪,সোনালী স্টেশনারি,,"৮,২০,৭০৪.৪০"\n')
    left, right = process(client, challan, ledger)
    for document in (left, right):
        (invoice,) = invoices(client, document)
        assert (invoice["invoice_number"], invoice["total"], invoice["currency"]) == ("INV-68168", "820704.40", "BDT")
        assert invoice["invoice_date"] == "2024-07-06" and invoice["supplier_name"] == "সোনালী স্টেশনারি"
    (pair,) = client.get("/api/compare", params={"left": left["id"], "right": right["id"]}).json()
    assert pair["result"] == "match"
    for query in ("সোনালী", "68168", "৬৮১৬৮"):
        assert left["id"] in {str(hit.document_id) for hit in search(session, query, Filters(), 5)}, query
    assert search(session, "আবহাওয়ার খবর", Filters(), 5) == []


def test_search_by_word_meaning_and_filter(client, session: Session, samples: Path):
    process(client, samples / "digital-01.pdf", samples / "digital-02.pdf")
    truth = json.loads((samples / "labels.json").read_text())["digital-01.pdf"]["invoices"][0]
    by_number = search(session, truth["invoice_number"], Filters(), 5)
    assert [h.invoice_number for h in by_number] == [truth["invoice_number"]] and "⟦" in by_number[0].snippet
    assert "Frozen berries 5kg" in search(session, "frozen fruit", Filters(), 1)[0].snippet  # no shared page word
    assert search(session, "frozen fruit", Filters(currency="JPY"), 5) == []
    assert search(session, "quantum physics lecture", Filters(), 5) == []
