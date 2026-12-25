from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.checks import check
from app.models import Invoice

PROOF = {"text": "x", "page": 1, "box": [0, 0, 1, 1]}
FIELDS = ("invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency")


def invoice(**changes) -> Invoice:
    values = {
        "invoice_number": "A-1", "invoice_date": date(2024, 5, 1), "supplier_name": "Acme", "customer_name": "Bolt",
        "subtotal": Decimal("30.00"), "tax": Decimal("6.00"), "total": Decimal("36.00"), "currency": "EUR",
        "line_items": [{"description": "Pen", "quantity": "3", "unit_price": "10.00", "amount": "30.00"}],
        "evidence": {name: dict(PROOF) for name in FIELDS},
    }  # fmt: skip
    return Invoice(first_page=1, last_page=1, **values | changes)


def codes(item: Invoice, confidence: float = 1.0) -> dict[str, str | None]:
    return {code: field for code, _, field, _ in check(item, {1: confidence})}


def without(field: str) -> dict:
    return {field: None, "evidence": {name: dict(PROOF) for name in FIELDS if name != field}}


def line(**changes) -> dict:
    return {"line_items": [{"description": "Pen", "quantity": "3", "unit_price": "10.00", "amount": "30.00"} | changes]}


def test_a_good_invoice_has_no_findings():
    assert codes(invoice()) == {}


@pytest.mark.parametrize(
    ("changes", "code", "field"),
    [
        (without("invoice_number"), "missing", "invoice_number"),
        ({"total": None}, "unreadable_value", "total"),
        ({"evidence": {"total": PROOF | {"box": None}}}, "not_on_page", "total"),
        ({"evidence": {"invoice_date": PROOF | {"ambiguous": True}}}, "ambiguous_date", "invoice_date"),
        ({"currency": None}, "unclear_currency", "currency"),
        ({"currency": "EURO"}, "bad_currency", "currency"),
        ({"total": Decimal("36.10")}, "total_mismatch", "total"),
        ({"total": Decimal(0)}, "zero_total", "total"),
        ({"tax": Decimal(-6)}, "negative", "tax"),
        ({"invoice_date": date.today() + timedelta(days=9)}, "future_date", "invoice_date"),
        (line(amount="31.00"), "line_math", "line_items"),
        (line(quantity="4", amount="40.00"), "lines_sum", "subtotal"),
    ],
)
def test_each_rule(changes: dict, code: str, field: str):
    assert codes(invoice(**changes)).get(code) == field


def test_a_blurred_page_sends_its_values_to_review():
    assert "poor_scan" in codes(invoice(), confidence=0.5)


def test_valid_layouts_are_not_flagged():
    assert codes(invoice(discount=Decimal(3), total=Decimal(33))) == {}  # discount after subtotal
    assert (
        codes(
            invoice(
                subtotal=Decimal(27),
                discount=Decimal(3),
                total=Decimal(33),
                line_items=[{"description": "Pen", "quantity": "3", "unit_price": "9.00", "amount": "27.00"}],
            )
        )
        == {}
    )  # and before it
    rounded = line(unit_price="10.003", amount="30.01")
    assert codes(invoice(**rounded, subtotal=Decimal("30.01"), total=Decimal("36.01"))) == {}


def test_a_corrected_value_needs_no_proof():
    assert codes(invoice(evidence={"total": {"corrected": True}})) == {}
