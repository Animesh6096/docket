"""What an extractor returns: every value exactly as printed, with its page, or nothing."""

from pydantic import BaseModel, Field


class Printed(BaseModel):
    text: str = Field(description="Copied character for character from the page")
    page: int


class Line(BaseModel):
    page: int
    description: str | None
    quantity: str | None
    unit_price: str | None
    amount: str | None = Field(description="Line total before tax when both are printed")


class Draft(BaseModel):
    invoice_number: Printed | None
    invoice_date: Printed | None
    supplier_name: Printed | None
    customer_name: Printed | None
    subtotal: Printed | None
    discount: Printed | None
    shipping: Printed | None
    tax: Printed | None
    total: Printed | None
    currency: Printed | None = Field(description="The printed code or symbol")
    currency_code: str | None = Field(description="ISO 4217 code, only when the page settles it")
    line_items: list[Line]


class Drafts(BaseModel):
    invoices: list[Draft]


class Start(BaseModel):
    page: int
    is_invoice: bool


class Starts(BaseModel):
    starts: list[Start]


AMOUNTS = ("subtotal", "discount", "shipping", "tax", "total")
FIELDS = ("invoice_number", "invoice_date", "supplier_name", "customer_name", *AMOUNTS, "currency")


def merge(first: Draft, second: Draft) -> Draft:
    """Join two parts of one invoice. Details come from the start, amounts from the end."""
    values = {}
    for name in Draft.model_fields:
        a, b = getattr(first, name), getattr(second, name)
        values[name] = [*a, *b] if name == "line_items" else (b or a) if name in AMOUNTS else (a or b)
    return Draft(**values)
