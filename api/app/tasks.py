"""Background work: open, read, split, extract. Every step can run twice without harm, so any crash is just a retry."""

import asyncio
import logging
import signal
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from functools import wraps
from pathlib import Path

import procrastinate
from sqlalchemy import exists, update
from sqlmodel import Session, col, delete, select

from app import search
from app.checks import confidences, recheck
from app.config import settings
from app.db import engine
from app.extract import extract, settle, split
from app.llm import explain
from app.models import Document, Event, Invoice, Issue, Page, Section, Status, now
from app.readers import PageData, Unreadable, count_pages, ocr_engine, page_image, read_pages

log = logging.getLogger("docintel")
CHUNK = 10
RETRIES = 3
OCR, AI = "ocr", "ai"  # one queue is bound by CPU, the other waits on the network, so each gets its own worker count

queue = procrastinate.App(
    connector=procrastinate.PsycopgConnector(conninfo=settings.database_url.replace("+psycopg", ""))
)


def stage(queue_name: str) -> Callable:
    """Register a step. Problems with the file fail at once with a clear message, anything else retries first."""

    def register(step: Callable) -> procrastinate.tasks.Task:
        @wraps(step)
        def run(context: procrastinate.JobContext, document_id: str, **pages: int) -> None:
            try:
                step(uuid.UUID(document_id), **pages)
            except Unreadable as error:
                _give_up(uuid.UUID(document_id), str(error), **pages)
            except Exception as error:
                if context.job.attempts < RETRIES:
                    raise
                log.exception("%s failed for %s", step.__name__, document_id)
                _give_up(uuid.UUID(document_id), explain(error), **pages)

        retry = procrastinate.RetryStrategy(max_attempts=RETRIES, exponential_wait=4)
        return queue.task(name=step.__name__, queue=queue_name, retry=retry, pass_context=True)(run)

    return register


def enqueue(session: Session, task: procrastinate.tasks.Task, document_id: uuid.UUID, **pages: int) -> None:
    """Queue a job inside the caller's transaction: the job exists if and only if the data it needs does."""
    connection = session.connection().connection.driver_connection
    task.configure(connection=connection).defer(document_id=str(document_id), **pages)


def file_path(document: Document) -> Path:
    return settings.data_dir / "files" / document.sha256


@stage(OCR)
def open_document(document_id: uuid.UUID) -> None:
    with Session(engine) as session:
        document = session.get_one(Document, document_id)
        pages = count_pages(file_path(document), document.kind)
        if pages > settings.max_pages:
            raise Unreadable(f"The document has {pages} pages. The limit is {settings.max_pages}.")
        session.exec(delete(Page).where(Page.document_id == document_id))
        session.add_all(Page(document_id=document_id, number=n) for n in range(1, pages + 1))
        document.page_count, document.status, document.error = pages, Status.reading, None
        session.add(Event(document_id=document_id, kind="opened", detail={"pages": pages}))
        size = pages if document.kind in ("sheet", "csv") else CHUNK  # a workbook is parsed whole anyway
        for first in range(1, pages + 1, size):
            enqueue(session, read_chunk, document_id, first=first, last=min(first + size - 1, pages))
        session.commit()


@stage(OCR)
def read_chunk(document_id: uuid.UUID, first: int, last: int) -> None:
    with Session(engine) as session:
        document = session.get_one(Document, document_id)
        path, kind = file_path(document), document.kind
    results = list(read_pages(path, kind, first, last))
    read = [page for page in results if isinstance(page, PageData)]
    with Session(engine) as session:
        for page, vector in zip(read, search.embed([page.text for page in read]), strict=True):
            values = vars(page) | {"embedding": vector if page.text else None, "error": None}
            session.exec(update(Page).where(Page.document_id == document_id, Page.number == page.number).values(values))
        for number, reason in (page for page in results if not isinstance(page, PageData)):
            _page_failed(session, document_id, number, number, reason)
        session.commit()
        _when_all_read(session, document_id)


def _page_failed(session: Session, document_id: uuid.UUID, first: int, last: int, reason: str) -> None:
    pages = Page.document_id == document_id, col(Page.number).between(first, last), col(Page.source).is_(None)
    session.exec(update(Page).where(*pages).values(error=reason))


def _when_all_read(session: Session, document_id: uuid.UUID) -> None:
    """Whichever chunk finishes last moves the document on. The conditional update lets exactly one of them win."""
    unread = exists().where(Page.document_id == document_id, col(Page.source).is_(None), col(Page.error).is_(None))
    moved = session.exec(
        update(Document)
        .where(Document.id == document_id, Document.status == Status.reading, ~unread)
        .values(status=Status.extracting)
    )
    if moved.rowcount:
        enqueue(session, split_document, document_id)
    session.commit()


@stage(AI)
def split_document(document_id: uuid.UUID) -> None:
    with Session(engine) as session:
        document = session.get_one(Document, document_id)
        pages = _load(session, document_id, 1, document.page_count or 0)
        if not pages:
            raise Unreadable("No page could be read.")
        if pages[0].sheet:
            names = list(dict.fromkeys(page.sheet for page in pages))
            sheets = [[page.number for page in pages if page.sheet == name] for name in names]
            sections = [(numbers[0], numbers[-1]) for numbers in sheets]
        elif not any(page.text for page in pages):
            raise Unreadable("No text was found. The scan may be blank or too faint.")
        else:
            sections = split(pages)
        session.exec(delete(Invoice).where(Invoice.document_id == document_id))
        session.exec(delete(Section).where(Section.document_id == document_id))
        for first, last in sections:
            session.add(Section(document_id=document_id, first_page=first, last_page=last))
            enqueue(session, extract_section, document_id, first=first, last=last)
        session.add(Event(document_id=document_id, kind="split", detail={"sections": len(sections)}))
        session.commit()
        _when_all_extracted(session, document_id)


@stage(AI)
def extract_section(document_id: uuid.UUID, first: int, last: int) -> None:
    with Session(engine) as session:
        document = session.get_one(Document, document_id)
        path, kind = file_path(document), document.kind
        pages = _load(session, document_id, first, last)
    drafts, usage = extract(pages, lambda number: page_image(path, kind, number, 1568)) if pages else ([], None)
    with Session(engine) as session:
        session.exec(
            delete(Invoice).where(Invoice.document_id == document_id, col(Invoice.first_page).between(first, last))
        )
        invoices = []
        for draft in drafts:
            printed = [
                value.page
                for name in Invoice.model_fields
                if (value := getattr(draft, name, None)) and hasattr(value, "page")
            ]
            seen = [p for p in (*printed, *(line.page for line in draft.line_items)) if first <= p <= last] or [first]
            invoices.append(
                Invoice(document_id=document_id, first_page=min(seen), last_page=max(seen), **settle(draft, pages))
            )
        session.add_all(invoices)
        recheck(session, invoices, confidences(session, document_id, first, last))
        session.exec(
            update(Section)
            .where(Section.document_id == document_id, Section.first_page == first)
            .values(done=True, error=None, usage=usage)
        )
        session.commit()
        _when_all_extracted(session, document_id)


def _load(session: Session, document_id: uuid.UUID, first: int, last: int) -> list[PageData]:
    query = select(Page).where(
        Page.document_id == document_id, col(Page.number).between(first, last), col(Page.source).is_not(None)
    )
    names = PageData.__dataclass_fields__
    return [PageData(**{n: getattr(p, n) for n in names}) for p in session.exec(query.order_by(col(Page.number)))]


def _when_all_extracted(session: Session, document_id: uuid.UUID) -> None:
    waiting = exists().where(Section.document_id == document_id, ~col(Section.done))
    moved = session.exec(
        update(Document)
        .where(Document.id == document_id, Document.status == Status.extracting, ~waiting)
        .values(status=Status.done, finished_at=now())
    )
    if not moved.rowcount:
        return session.commit()
    session.exec(delete(Issue).where(Issue.document_id == document_id, col(Issue.invoice_id).is_(None)))
    bad_pages = select(Page.error).where(Page.document_id == document_id, col(Page.error).is_not(None))
    bad_sections = select(Section.first_page, Section.last_page, Section.error).where(
        Section.document_id == document_id, col(Section.error).is_not(None)
    )
    notes = [("page_failed", message) for message in session.exec(bad_pages)]
    notes += [("section_failed", f"Pages {a} to {b}: {error}") for a, b, error in session.exec(bad_sections)]
    found = session.exec(select(Invoice.id).where(Invoice.document_id == document_id)).all()
    if not found and not notes:
        notes = [("no_invoice", "No invoice or receipt was found in this document.")]
    for code, message in notes:
        session.add(Issue(document_id=document_id, code=code, severity="error", message=message))
    session.add(Event(document_id=document_id, kind="finished", detail={"invoices": len(found)}))
    session.commit()


def _give_up(document_id: uuid.UUID, reason: str, first: int = 0, last: int = 0) -> None:
    """A failed step costs its own pages only. A step for the whole document fails the document."""
    with Session(engine) as session:
        session.add(Event(document_id=document_id, kind="failed", detail={"reason": reason, "pages": [first, last]}))
        document = session.get_one(Document, document_id)
        if first and document.status == Status.reading:
            _page_failed(session, document_id, first, last, reason)
            session.commit()
            return _when_all_read(session, document_id)
        if first:
            section = Section.document_id == document_id, Section.first_page == first
            session.exec(update(Section).where(*section).values(done=True, error=reason))
            session.commit()
            return _when_all_extracted(session, document_id)
        document.status, document.error, document.finished_at = Status.failed, reason, now()
        session.commit()


def reprocess(session: Session, document: Document, actor: str) -> None:
    """Pick up where it went wrong: unread pages are read again, failed sections extracted again, else start over."""
    mine = Page.document_id == document.id
    bad = session.exec(select(Page.number).where(mine, col(Page.error).is_not(None)).order_by(col(Page.number))).all()
    failed = session.exec(
        select(Section).where(Section.document_id == document.id, col(Section.error).is_not(None))
    ).all()
    document.error, document.finished_at = None, None
    if bad:
        document.status = Status.reading
        session.exec(update(Page).where(mine, col(Page.error).is_not(None)).values(error=None))
        for number in bad:
            enqueue(session, read_chunk, document.id, first=number, last=number)
    elif failed:
        document.status = Status.extracting
        for section in failed:
            section.done, section.error = False, None
            enqueue(session, extract_section, document.id, first=section.first_page, last=section.last_page)
    else:
        document.status = Status.queued
        enqueue(session, open_document, document.id)
    session.add(Event(document_id=document.id, kind="reprocessed", actor=actor))


@queue.periodic(cron="* * * * *")
@queue.task(queue=OCR, queueing_lock="rescue", pass_context=True)
async def rescue_stalled_jobs(context: procrastinate.JobContext, timestamp: int) -> None:
    """Hand the jobs of a crashed worker to a live one. A file that keeps killing workers is given up on."""
    manager = context.app.job_manager
    for job in await manager.get_stalled_jobs():
        if job.attempts >= RETRIES and "document_id" in job.task_kwargs:
            kwargs = dict(job.task_kwargs)
            await asyncio.to_thread(
                _give_up, uuid.UUID(kwargs.pop("document_id")), "Processing kept crashing.", **kwargs
            )
            await manager.finish_job(job, procrastinate.jobs.Status.FAILED, delete_job=False)
        else:
            await manager.retry_job(job, retry_at=datetime.now(UTC))


async def work() -> None:
    ocr_engine(), search.embedder()  # load once here, not once per thread
    loop = asyncio.get_running_loop()
    loop.set_default_executor(ThreadPoolExecutor(settings.ocr_workers + settings.ai_workers + 4))
    async with queue.open_async():
        workers = [
            asyncio.create_task(queue.run_worker_async(queues=[name], concurrency=n, install_signal_handlers=False))
            for name, n in ((OCR, settings.ocr_workers), (AI, settings.ai_workers))
        ]
        for name in (signal.SIGINT, signal.SIGTERM):  # let running jobs finish, take no new ones
            loop.add_signal_handler(name, lambda: [worker.cancel() for worker in workers])
        await asyncio.gather(*workers, return_exceptions=True)


if __name__ == "__main__":
    logging.basicConfig(level="INFO", format="%(asctime)s %(levelname)s %(name)s %(message)s")
    asyncio.run(work())
