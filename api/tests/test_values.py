from datetime import date
from decimal import Decimal

import pytest

from app.readers import PageData
from app.values import US_ADDRESS, ambiguous_date, locate, month_first, parse_amount, parse_date


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("1,234.50", "1234.50"), ("1.234,50 €", "1234.50"), ("$ 1 579 929,37", "1579929.37"), ("(12.00)", "-12.00"),
        ("1'234.50", "1234.50"), ("-7", "-7"), ("0,85", "0.85"), ("1,234", "1234"), ("Rs. 1,00,000.00", "100000.00"),
        ("Tk 1,500/-", "1500"), ("৳ ১,২৩,৪৫৬.৫০", "123456.50"), ("২,৫০০/= টাকা", "2500"), ("টা. ৫০০", "500"),
        ("19%", None), ("n/a", None), ("", None), (None, None),
    ],
)  # fmt: skip
def test_parse_amount(text, value):
    assert parse_amount(text) == (value and Decimal(value))


@pytest.mark.parametrize(
    ("text", "us", "value"),
    [
        ("2024-02-03", None, date(2024, 2, 3)), ("03/02/2024", False, date(2024, 2, 3)),
        ("03/02/2024", True, date(2024, 3, 2)), ("31/01/2024", True, date(2024, 1, 31)),
        ("3rd March 2024", None, date(2024, 3, 3)), ("Mar 3, 2024", None, date(2024, 3, 3)),
        ("১৫ মার্চ, ২০২৫ ইং", None, date(2025, 3, 15)), ("০৫/০৩/২০২৫", None, date(2025, 3, 5)),
        ("১৫/১২/১৪৩২", None, None), ("১৫ই ফেব্রুয়ারী ২০২৫", None, date(2025, 2, 15)),
        ("31.02.2024", None, None), ("soon", None, None),
    ],
)  # fmt: skip
def test_parse_date(text, us, value):
    assert parse_date(text, us) == value


def test_date_order_comes_from_the_whole_document():
    assert month_first("01/02/2024 and 12/31/2024") is True
    assert month_first("01/02/2024 and 31/12/2024") is False
    assert month_first("01/02/2024") is None
    assert ambiguous_date("01/02/2024", None) and not ambiguous_date("05/05/2024", None)


def test_us_address():
    assert US_ADDRESS.search("Maxside, DC 65686") and not US_ADDRESS.search("DE 20095 Hamburg")


def test_locate_needs_the_exact_digits():
    spans = [
        ("Total 1,234.50", 0.1, 0.1, 0.4, 0.12),
        ("Acme Tools Ltd", 0.1, 0.2, 0.4, 0.22),
        ("€", 0.5, 0.1, 0.52, 0.12),
    ]
    page = PageData(1, "ocr", "", spans)
    assert locate("1,234.50", page) and locate("Acne Tools Ltd", page) and locate("€", page)
    assert locate("1,234.51", page) is None and locate("234.50", page) is None and locate("Other GmbH", page) is None


def test_locate_tells_bangla_words_apart():
    page = PageData(1, "ocr", "", [("বিল নম্বর ৬৮১৬৮", 0.1, 0.1, 0.4, 0.12)])
    assert locate("বিল", page) and locate("৬৮১৬৮", page)
    assert locate("বেল", page) is None and locate("৬৮১৬", page) is None
