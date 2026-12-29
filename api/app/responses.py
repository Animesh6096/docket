"""Request and response bodies of the REST API. The web client's types are generated from these."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, Field, StringConstraints

from app.models import Role, Status

Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254)]


class Credentials(BaseModel):
    email: Email
    password: str


class Me(BaseModel):
    email: str
    role: Role
    extractor: str


class NewPerson(BaseModel):
    email: Annotated[Email, Field(pattern=r"^[^@\s]+@[^@\s]+$")]
    password: str = Field(min_length=12, max_length=200)
    role: Role = Role.reviewer


class Person(BaseModel):
    id: int
    email: str
    role: Role


class DeletionOut(BaseModel):
    id: int
    document_name: str
    invoices: int
    actor: str
    created_at: datetime


class DeletionList(BaseModel):
    total: int
    items: list[DeletionOut]


class DocumentOut(BaseModel):
    id: uuid.UUID
    name: str
    kind: str
    size: int
    status: Status
    error: str | None
    page_count: int | None
    created_at: datetime
    finished_at: datetime | None
    pages_read: int = 0
    sections: int = 0
    sections_done: int = 0
    invoices: int = 0
    issues: int = 0


class DocumentList(BaseModel):
    """One page of the documents that match. The two counts are of all documents."""

    total: int
    to_check: int
    failed: int
    items: list[DocumentOut]


class Upload(BaseModel):
    name: str
    document: DocumentOut | None = None
    already_known: bool = False
    error: str | None = None


class IssueOut(BaseModel):
    code: str
    severity: str
    field: str | None
    message: str


class LineItem(BaseModel):
    description: str | None = Field(default=None, max_length=2000)
    quantity: Decimal | None = None
    unit_price: Decimal | None = None
    amount: Decimal | None = None


class InvoiceChange(BaseModel):
    """Only the fields that are sent are changed. Send null to clear one."""

    invoice_number: str | None = Field(default=None, max_length=200)
    invoice_date: date | None = None
    supplier_name: str | None = Field(default=None, max_length=500)
    customer_name: str | None = Field(default=None, max_length=500)
    subtotal: Decimal | None = None
    discount: Decimal | None = None
    shipping: Decimal | None = None
    tax: Decimal | None = None
    total: Decimal | None = None
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    line_items: list[LineItem] = Field(default=[], max_length=5000)
    approved: bool = False


class InvoiceOut(BaseModel):
    id: int
    document_id: uuid.UUID
    document_name: str
    first_page: int
    last_page: int
    invoice_number: str | None
    invoice_date: date | None
    supplier_name: str | None
    customer_name: str | None
    subtotal: Decimal | None
    discount: Decimal | None
    shipping: Decimal | None
    tax: Decimal | None
    total: Decimal | None
    currency: str | None
    line_items: list[LineItem]
    evidence: dict[str, Any]
    needs_review: bool
    reviewed_at: datetime | None
    issues: list[IssueOut]


class InvoiceList(BaseModel):
    total: int
    items: list[InvoiceOut]


class EventOut(BaseModel):
    kind: str
    detail: dict[str, Any]
    actor: str
    created_at: datetime


class Usage(BaseModel):
    """Tokens one model read and wrote to extract the invoices. Splitting the file and failed tries are not counted."""

    model: str
    input_tokens: int
    output_tokens: int


class DocumentDetail(DocumentOut):
    problems: list[IssueOut]
    history: list[EventOut]
    usage: list[Usage]


class PageOut(BaseModel):
    number: int
    source: str | None
    text: str
    spans: list[tuple[str, float, float, float, float]]
    confidence: float | None
    sheet: str | None
    error: str | None
