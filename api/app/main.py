import hashlib
import io
import mimetypes
import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Annotated, Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response, UploadFile
from sqlalchemy import BigInteger, func, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import aliased
from sqlmodel import Session, col, select
from starlette.middleware.sessions import SessionMiddleware

from app import search as finder
from app import tasks
from app.auth import AdminDep, EmailDep, UserDep, current_user, ensure_admin, hasher, verify
from app.checks import ONE_AT_A_TIME, approve, confidences, recheck, remove
from app.compare import Pair, compare
from app.config import settings
from app.db import SessionDep
from app.export import TYPES, Format, to_csv, to_xlsx
from app.models import Deletion, Document, Event, Invoice, Issue, Page, Section, Status, User
from app.readers import Unreadable, page_image, sniff
from app.responses import (
    Credentials,
    DeletionList,
    DeletionOut,
    DocumentDetail,
    DocumentList,
    DocumentOut,
    InvoiceChange,
    InvoiceList,
    InvoiceOut,
    IssueOut,
    Me,
    NewPerson,
    PageOut,
    Person,
    Upload,
    Usage,
)

MB = 1024 * 1024
WEB = Path(__file__).parents[2] / "web" / "dist"
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
}
# Python 3.12 does not know these two, and "nosniff" tells browsers not to guess.
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/woff2", ".woff2")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    (settings.data_dir / "files").mkdir(parents=True, exist_ok=True)
    ensure_admin()
    yield


app = FastAPI(title="Docket", version="1.0.0", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(
    SessionMiddleware,
    secret_key=settings.secret_key,
    max_age=12 * 3600,
    same_site="lax",
    https_only=settings.https_only,
)
public = APIRouter(prefix="/api", tags=["session"])
api = APIRouter(prefix="/api", dependencies=[Depends(current_user)])


@app.middleware("http")
async def secure(request: Request, call_next: Any) -> Response:
    response = await call_next(request)
    if not request.url.path.startswith("/api/docs"):  # Swagger UI loads from a CDN
        response.headers.update(HEADERS)
    response.headers.setdefault("Cache-Control", "no-cache")  # browsers ask each time, so an update shows at once
    return response


@public.post("/login")
def login(body: Credentials, request: Request, session: SessionDep) -> Me:
    user = verify(session, body.email, body.password, request.client.host if request.client else "")
    request.session["user"] = user.id
    return me(user)


@public.post("/logout", status_code=204)
def logout(request: Request) -> None:
    request.session.clear()


@public.get("/health")
def health(session: SessionDep) -> dict[str, str]:
    session.exec(text("SELECT 1"))
    return {"status": "ok"}


@api.get("/me", tags=["session"])
def me(user: UserDep) -> Me:
    reads = settings.llm_model if settings.llm_key else "built-in rules"
    return Me(email=user.email, role=user.role, extractor=reads)


@api.get("/people", tags=["people"])
def list_people(session: SessionDep, _: AdminDep) -> list[Person]:
    return [Person(**user.model_dump(warnings=False)) for user in session.exec(select(User).order_by(User.email))]


@api.post("/people", status_code=201, tags=["people"])
def add_person(body: NewPerson, session: SessionDep, _: AdminDep) -> Person:
    values = {"email": body.email, "password_hash": hasher.hash(body.password), "role": body.role}
    added = session.exec(insert(User).values(**values).on_conflict_do_nothing().returning(User.id)).first()
    if not added:
        raise HTTPException(409, "This email address already has an account.")
    session.commit()
    return Person(id=added[0], email=body.email, role=body.role)


@api.delete("/people/{person_id}", status_code=204, tags=["people"])
def remove_person(person_id: int, session: SessionDep, admin: AdminDep) -> None:
    """Close an account and end its sessions. What the person did stays in the history of the documents."""
    person = session.get(User, person_id)
    if not person:
        raise HTTPException(404, "Person not found.")
    if person.email == admin:  # so there is always an admin left
        raise HTTPException(409, "You cannot remove your own account.")
    session.delete(person)
    session.commit()


@api.get("/deletions", tags=["people"])
def list_deletions(
    session: SessionDep,
    _: AdminDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DeletionList:
    """Who deleted which document, the latest first."""
    rows = session.exec(select(Deletion).order_by(col(Deletion.id).desc()).limit(limit).offset(offset))
    total = session.exec(select(func.count()).select_from(Deletion)).one()
    return DeletionList(total=total, items=[DeletionOut(**row.model_dump()) for row in rows])


@api.post("/documents", status_code=202, tags=["documents"], max_body_size=4 * settings.max_file_mb * MB)
def upload(files: list[UploadFile], session: SessionDep, email: EmailDep) -> list[Upload]:
    """Queue any number of files. Each is accepted or refused on its own, and a file seen before is not run twice."""
    return [_accept(file, session, email) for file in files]


def _accept(file: UploadFile, session: Session, email: str) -> Upload:
    name = Path(file.filename or "file").name[:255]
    folder = settings.data_dir / "files"
    try:
        kind = sniff(file.file.read(4096), name)
        file.file.seek(0)
        if (file.size or 0) > settings.max_file_mb * MB:
            raise Unreadable(f"The file is larger than {settings.max_file_mb} MB.")
    except Unreadable as error:
        return Upload(name=name, error=str(error))
    digest = hashlib.sha256()
    with NamedTemporaryFile(dir=folder, delete=False) as target:
        while block := file.file.read(MB):
            digest.update(block)
            target.write(block)
    _hold_file(session, digest.hexdigest())
    Path(target.name).replace(folder / digest.hexdigest())
    values = {"id": uuid.uuid4(), "name": name, "kind": kind, "sha256": digest.hexdigest(), "size": file.size or 0}
    new = insert(Document).values(**values).on_conflict_do_nothing(index_elements=["sha256"]).returning(Document.id)
    added = session.exec(new).first()
    document = session.exec(select(Document).where(Document.sha256 == digest.hexdigest())).one()
    if added:
        session.add(Event(document_id=document.id, kind="uploaded", actor=email))
        session.flush()
        tasks.enqueue(session, tasks.open_document, document.id)
    session.commit()
    return Upload(name=name, document=_with_progress(session, [document])[0], already_known=not added)


def _hold_file(session: Session, sha256: str) -> None:
    """Until the commit, nobody else adds or deletes this file. Else a delete could take the file of a new upload."""
    session.exec(select(func.pg_advisory_xact_lock(func.hashtext(sha256))))


@api.get("/documents", tags=["documents"])
def list_documents(
    session: SessionDep,
    status: Status | None = None,
    needs_review: bool = False,
    name: str | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DocumentList:
    waiting = (Document.status == Status.done) & (
        select(Invoice.id).where(Invoice.document_id == Document.id, col(Invoice.needs_review)).exists()
        | select(Issue.id).where(Issue.document_id == Document.id, col(Issue.invoice_id).is_(None)).exists()
    )
    tally = select(func.count()).select_from(Document)
    query = select(Document)
    if needs_review:
        query = query.where(waiting)
    if status:
        query = query.where(Document.status == status)
    if name:
        query = query.where(col(Document.name).icontains(name, autoescape=True))
    total = session.exec(select(func.count()).select_from(query.subquery())).one()
    rows = session.exec(query.order_by(col(Document.created_at).desc()).limit(limit).offset(offset)).all()
    return DocumentList(
        total=total,
        to_check=session.exec(tally.where(waiting)).one(),
        failed=session.exec(tally.where(Document.status == Status.failed)).one(),
        items=_with_progress(session, rows),
    )


def _with_progress(session: Session, documents: Sequence[Document]) -> list[DocumentOut]:
    ids = [document.id for document in documents]

    def count(model: Any, *where: Any) -> dict[uuid.UUID, int]:
        query = select(model.document_id, func.count()).where(col(model.document_id).in_(ids), *where)
        return dict(session.exec(query.group_by(model.document_id)).all())

    counts = {
        "pages_read": count(Page, col(Page.source).is_not(None) | col(Page.error).is_not(None)),
        "sections": count(Section),
        "sections_done": count(Section, col(Section.done)),
        "invoices": count(Invoice),
        "issues": count(Invoice, col(Invoice.needs_review)),
    }
    problems = count(Issue, col(Issue.invoice_id).is_(None))
    return [
        DocumentOut(**d.model_dump(warnings=False), **{k: v.get(d.id, 0) for k, v in counts.items() if k != "issues"},
                    issues=counts["issues"].get(d.id, 0) + problems.get(d.id, 0))
        for d in documents
    ]  # fmt: skip


def _document(session: Session, document_id: uuid.UUID) -> Document:
    if document := session.get(Document, document_id):
        return document
    raise HTTPException(404, "Document not found.")


@api.get("/documents/{document_id}", tags=["documents"])
def get_document(document_id: uuid.UUID, session: SessionDep) -> DocumentDetail:
    document = _document(session, document_id)
    problems = session.exec(
        select(Issue).where(Issue.document_id == document_id, col(Issue.invoice_id).is_(None)).order_by(col(Issue.id))
    )
    history = session.exec(select(Event).where(Event.document_id == document_id).order_by(col(Event.id)))
    used = col(Section.usage)
    model = used["model"].astext
    tokens = (func.sum(used[name].astext.cast(BigInteger)) for name in ("input_tokens", "output_tokens"))
    usage = session.exec(
        select(model, *tokens).where(Section.document_id == document_id, model.is_not(None)).group_by(model)
    )
    return DocumentDetail(
        **_with_progress(session, [document])[0].model_dump(),
        problems=[p.model_dump() for p in problems],
        history=[e.model_dump() for e in history],
        usage=[Usage(model=name, input_tokens=read, output_tokens=written) for name, read, written in usage],
    )


@api.post("/documents/{document_id}/reprocess", status_code=202, tags=["documents"])
def reprocess(document_id: uuid.UUID, session: SessionDep, email: EmailDep) -> DocumentOut:
    document = session.get(Document, document_id, with_for_update=True) or _document(session, document_id)
    if document.status not in (Status.done, Status.failed):
        raise HTTPException(409, "The document is still being processed.")
    touched = select(Event.id).where(Event.document_id == document_id, col(Event.kind).in_(["corrected", "approved"]))
    if session.exec(touched.limit(1)).first():
        raise HTTPException(
            409, "People have already reviewed this document. Processing it again would lose their work."
        )
    tasks.reprocess(session, document, email)
    session.commit()
    return _with_progress(session, [document])[0]


@api.delete("/documents/{document_id}", status_code=204, tags=["documents"])
def delete_document(document_id: uuid.UUID, session: SessionDep, admin: AdminDep) -> None:
    """Delete the file and all that was read from it, for good. Only its name and who deleted it are kept."""
    document = _document(session, document_id)
    invoices = _with_progress(session, [document])[0].invoices
    note = Deletion(document_name=document.name, invoices=invoices, actor=admin)
    path = tasks.file_path(document)
    _hold_file(session, document.sha256)
    if not remove(session, document_id):
        raise HTTPException(409, "The document is still being processed.")
    session.add(note)
    path.unlink(missing_ok=True)  # before the commit: if this fails the document is still listed and can be tried again
    session.commit()


@api.get("/documents/{document_id}/pages/{number}", tags=["documents"])
def get_page(document_id: uuid.UUID, number: int, session: SessionDep) -> PageOut:
    if page := session.get(Page, (document_id, number)):
        return PageOut(**page.model_dump(include=set(PageOut.model_fields)))
    raise HTTPException(404, "Page not found.")


@api.get("/documents/{document_id}/pages/{number}/image", tags=["documents"], response_class=Response)
def get_page_image(
    document_id: uuid.UUID, number: int, session: SessionDep, width: Annotated[int, Query(ge=100, le=1400)] = 1400
) -> Response:
    document = _document(session, document_id)
    if document.kind in ("sheet", "csv") or not 1 <= number <= (document.page_count or 0):
        raise HTTPException(404, "This page has no image.")
    try:
        image = page_image(tasks.file_path(document), document.kind, number, width)
    except Exception as error:
        raise HTTPException(422, "This page cannot be shown.") from error
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=82, method=2)
    headers = {"Cache-Control": "private, max-age=86400, immutable"}
    return Response(buffer.getvalue(), media_type="image/webp", headers=headers)


def _invoices(session: Session, rows: Sequence[Invoice]) -> list[InvoiceOut]:
    issues: dict[int | None, list[IssueOut]] = {}
    for issue in session.exec(
        select(Issue).where(col(Issue.invoice_id).in_([r.id for r in rows])).order_by(col(Issue.id))
    ):
        issues.setdefault(issue.invoice_id, []).append(IssueOut(**issue.model_dump()))
    names = dict(
        session.exec(
            select(Document.id, Document.name).where(col(Document.id).in_({r.document_id for r in rows}))
        ).all()
    )
    return [InvoiceOut(**r.model_dump(), document_name=names[r.document_id], issues=issues.get(r.id, [])) for r in rows]


@api.get("/invoices", tags=["invoices"])
def list_invoices(
    session: SessionDep,
    filters: Annotated[finder.Filters, Depends()],
    document_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> InvoiceList:
    i, wanted, order = _matching(filters, document_id)
    query = select(i).where(*wanted)
    total = session.exec(select(func.count()).select_from(query.subquery())).one()
    return InvoiceList(
        total=total, items=_invoices(session, session.exec(query.order_by(*order).limit(limit).offset(offset)).all())
    )


def _matching(filters: finder.Filters, document_id: uuid.UUID | None) -> tuple[Any, list, tuple]:
    """The table of invoices, which of its rows are asked for, and their order."""
    i = aliased(Invoice, name="i")
    wanted = [text(finder.FILTERS).bindparams(**filters.params())]
    if document_id:
        wanted.append(i.document_id == document_id)
    # invoices of one document finish in any order, so the order of the pages decides
    return i, wanted, (col(i.first_page), col(i.id)) if document_id else (col(i.id).desc(),)


@api.get("/invoices/export", tags=["invoices"], response_class=Response)
def export_invoices(
    session: SessionDep,
    filters: Annotated[finder.Filters, Depends()],
    document_id: uuid.UUID | None = None,
    format: Format = "xlsx",
) -> Response:
    """Every invoice that matches, as an Excel or CSV file. Its status says whether somebody still has to check it."""
    i, wanted, order = _matching(filters, document_id)
    problems = select(func.string_agg(Issue.message, "; ")).where(Issue.invoice_id == i.id).scalar_subquery()
    rows = session.exec(
        select(i, Document.name, problems)
        .join(Document, col(Document.id) == i.document_id)
        .where(*wanted)
        .order_by(*order)
        .execution_options(yield_per=500)
    )
    body = to_xlsx(rows) if format == "xlsx" else to_csv(rows)
    headers = {"Content-Disposition": f'attachment; filename="invoices-{date.today()}.{format}"'}
    return Response(body, media_type=TYPES[format], headers=headers)


@api.get("/invoices/{invoice_id}", tags=["invoices"])
def get_invoice(invoice_id: int, session: SessionDep) -> InvoiceOut:
    if invoice := session.get(Invoice, invoice_id):
        return _invoices(session, [invoice])[0]
    raise HTTPException(404, "Invoice not found.")


@api.patch("/invoices/{invoice_id}", tags=["invoices"])
def correct_invoice(invoice_id: int, body: InvoiceChange, session: SessionDep, email: EmailDep) -> InvoiceOut:
    """Save corrections and run every check again. The old and new values go into the history."""
    session.exec(ONE_AT_A_TIME)  # before the row, in the order a delete takes them, so the two cannot block each other
    invoice = session.get(Invoice, invoice_id, with_for_update=True)
    if not invoice:
        raise HTTPException(404, "Invoice not found.")
    before = invoice.model_dump(mode="json")
    sent = body.model_dump(exclude_unset=True, exclude={"approved"})
    changes = {}
    for field, value in sent.items():
        if field == "line_items":
            value = [item.model_dump(mode="json") for item in body.line_items]
        elif isinstance(value, str):
            value = value.strip() or None
        if value != getattr(invoice, field):
            setattr(invoice, field, value)
            changes[field] = value
    if changes:
        invoice.reviewed_at = None
        marks = {f: (invoice.evidence.get(f) or {}) | {"corrected": True} for f in changes if f != "line_items"}
        invoice.evidence = invoice.evidence | marks
        after = invoice.model_dump(mode="json")
        detail = {field: {"from": before[field], "to": after[field]} for field in changes}
        session.add(
            Event(document_id=invoice.document_id, invoice_id=invoice.id, kind="corrected", detail=detail, actor=email)
        )
    if body.approved:
        approve(invoice)
        session.add(Event(document_id=invoice.document_id, invoice_id=invoice.id, kind="approved", actor=email))
    pages = confidences(session, invoice.document_id, invoice.first_page, invoice.last_page)
    recheck(session, [invoice], pages, edited=True)
    session.commit()
    return _invoices(session, [invoice])[0]


@api.get("/search", tags=["search"])
def search(
    session: SessionDep,
    filters: Annotated[finder.Filters, Depends()],
    q: Annotated[str, Query(min_length=1, max_length=500)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[finder.Hit]:
    """Pages that match by keyword or by meaning, best first, with the invoice on that page."""
    return finder.search(session, q, filters, limit)


@api.get("/compare", tags=["compare"])
def compare_documents(left: uuid.UUID, right: uuid.UUID, session: SessionDep) -> list[Pair]:
    """Cross-check two processed documents of any type: PDF with PDF, PDF with Excel, and so on."""
    sides = []
    for document_id in (left, right):
        if _document(session, document_id).status != Status.done:
            raise HTTPException(409, "Both documents must have finished processing.")
        mine = select(Invoice).where(Invoice.document_id == document_id)
        sides.append(list(session.exec(mine.order_by(col(Invoice.first_page), col(Invoice.id)))))
    return compare(*sides)


app.include_router(public)
app.include_router(api)
if WEB.exists():
    app.frontend("/", directory=WEB, fallback="index.html")
