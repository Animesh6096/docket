import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from pgvector.sqlalchemy import HALFVEC
from sqlalchemy import Column, Computed, Date, DateTime, Index, Numeric, Text, func
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlmodel import Field, SQLModel

EMBEDDING_SIZE = 512
NUMBER_KEY = "upper(regexp_replace(invoice_number, '[^[:alnum:]]', '', 'g'))"  # INV-001 equals inv 001


def now() -> datetime:
    return datetime.now(UTC)


def cascade(**options: Any) -> Any:
    return Field(foreign_key="documents.id", ondelete="CASCADE", **options)


class Status(StrEnum):
    queued = "queued"
    reading = "reading"
    extracting = "extracting"
    done = "done"
    failed = "failed"


class Role(StrEnum):
    admin = "admin"
    reviewer = "reviewer"


class User(SQLModel, table=True):
    """Someone who can sign in. Only an admin adds and removes people, and deletes documents."""

    __tablename__ = "users"
    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(unique=True)  # in small letters
    password_hash: str
    role: Role = Field(sa_type=Text)


class Document(SQLModel, table=True):
    __tablename__ = "documents"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    name: str
    kind: str
    sha256: str = Field(unique=True)
    size: int
    status: Status = Field(default=Status.queued, sa_type=Text, index=True)
    error: str | None = None
    page_count: int | None = None
    created_at: datetime = Field(default_factory=now, sa_type=DateTime(timezone=True), index=True)
    finished_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))


class Page(SQLModel, table=True):
    """One page or block of sheet rows. `source` stays null until the page has been read."""

    __tablename__ = "pages"
    __table_args__ = (
        Index("pages_search", "search", postgresql_using="gin"),
        Index(
            "pages_embedding", "embedding", postgresql_using="hnsw", postgresql_ops={"embedding": "halfvec_cosine_ops"}
        ),
    )
    document_id: uuid.UUID = cascade(primary_key=True)
    number: int = Field(primary_key=True)
    source: str | None = None
    text: str = ""
    spans: list[Any] = Field(default_factory=list, sa_type=JSONB)
    confidence: float | None = None
    sheet: str | None = None
    error: str | None = None
    embedding: Any = Field(default=None, sa_type=HALFVEC(EMBEDDING_SIZE), nullable=True)
    search: Any = Field(
        default=None, sa_column=Column(TSVECTOR, Computed("to_tsvector('simple', text)", persisted=True))
    )


class Section(SQLModel, table=True):
    """A run of pages extracted together, usually one invoice. The unit of AI work, retry and cost."""

    __tablename__ = "sections"
    document_id: uuid.UUID = cascade(primary_key=True)
    first_page: int = Field(primary_key=True)
    last_page: int
    done: bool = False
    error: str | None = None
    usage: dict[str, Any] | None = Field(default=None, sa_type=JSONB)


class Invoice(SQLModel, table=True):
    __tablename__ = "invoices"
    id: int | None = Field(default=None, primary_key=True)
    document_id: uuid.UUID = cascade(index=True)
    first_page: int
    last_page: int
    invoice_number: str | None = None
    invoice_date: date | None = Field(default=None, sa_type=Date, index=True)
    supplier_name: str | None = None
    customer_name: str | None = None
    subtotal: Decimal | None = Field(default=None, sa_type=Numeric)
    discount: Decimal | None = Field(default=None, sa_type=Numeric)
    shipping: Decimal | None = Field(default=None, sa_type=Numeric)
    tax: Decimal | None = Field(default=None, sa_type=Numeric)
    total: Decimal | None = Field(default=None, sa_type=Numeric)
    currency: str | None = None
    line_items: list[dict[str, Any]] = Field(default_factory=list, sa_type=JSONB)
    evidence: dict[str, Any] = Field(default_factory=dict, sa_type=JSONB)
    needs_review: bool = Field(default=False, index=True)
    reviewed_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    number_key: str | None = Field(
        default=None,
        sa_column=Column(Text, Computed(NUMBER_KEY, persisted=True), index=True),
    )


class Issue(SQLModel, table=True):
    """A failed check. An `error` sends the invoice to review; a `warning` is only shown."""

    __tablename__ = "issues"
    id: int | None = Field(default=None, primary_key=True)
    document_id: uuid.UUID = cascade(index=True)
    invoice_id: int | None = Field(default=None, foreign_key="invoices.id", ondelete="CASCADE", index=True)
    code: str
    severity: str
    field: str | None = None
    message: str


class Event(SQLModel, table=True):
    """Append-only history: processing steps and every human change with its old and new value."""

    __tablename__ = "events"
    id: int | None = Field(default=None, primary_key=True)
    document_id: uuid.UUID = cascade(index=True)
    invoice_id: int | None = None
    kind: str
    detail: dict[str, Any] = Field(default_factory=dict, sa_type=JSONB)
    actor: str = "system"
    created_at: datetime = Field(
        default=None, sa_column=Column(DateTime(timezone=True), server_default=func.clock_timestamp(), nullable=False)
    )


class Deletion(SQLModel, table=True):
    """What is left of a deleted document: its name, and who deleted it."""

    __tablename__ = "deletions"
    id: int | None = Field(default=None, primary_key=True)
    document_name: str
    invoices: int
    actor: str
    created_at: datetime = Field(default_factory=now, sa_type=DateTime(timezone=True))
