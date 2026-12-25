"""Keyword and meaning in one query, over the same rows as the filters."""

import re
import uuid
from datetime import date
from decimal import Decimal
from functools import cache
from typing import Any
from unicodedata import normalize

from pydantic import BaseModel
from sqlalchemy import text
from sqlmodel import Session

from app.values import DIGITS

NEAR = 0.27  # cosine distance beyond which a page is not about the query, set by running evals/find.py
EXACT = re.compile(r"\S*\d\S*|.*[ঁ-ৣ].*")  # an invoice number has no meaning to compare, and the model knows no Bangla
OTHER_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯0123456789", "0123456789০১২৩৪৫৬৭৮৯")  # so that 681 also finds ৬৮১
FILTERS = """
    (CAST(:supplier AS text) IS NULL OR i.supplier_name ILIKE '%' || :supplier || '%')
    AND (CAST(:number AS text) IS NULL OR i.invoice_number ILIKE '%' || :number || '%')
    AND (CAST(:currency AS text) IS NULL OR i.currency = upper(:currency))
    AND (CAST(:date_from AS date) IS NULL OR i.invoice_date >= :date_from)
    AND (CAST(:date_to AS date) IS NULL OR i.invoice_date <= :date_to)
    AND (CAST(:min_total AS numeric) IS NULL OR i.total >= :min_total)
    AND (CAST(:max_total AS numeric) IS NULL OR i.total <= :max_total)
    AND (CAST(:needs_review AS boolean) IS NULL OR i.needs_review = :needs_review)
"""
COVERS = "i.document_id = p.document_id AND p.number BETWEEN i.first_page AND i.last_page"


class Filters(BaseModel):
    supplier: str | None = None
    number: str | None = None
    currency: str | None = None
    date_from: date | None = None
    date_to: date | None = None
    min_total: Decimal | None = None
    max_total: Decimal | None = None
    needs_review: bool | None = None

    def params(self) -> dict[str, Any]:
        escaped = {k: re.sub(r"([\\%_])", r"\\\1", v) for k, v in self if isinstance(v, str)}
        return dict(self) | escaped | {"number": (escaped.get("number") or "").translate(DIGITS) or None}


@cache
def embedder():
    from fastembed import TextEmbedding

    return TextEmbedding("jinaai/jina-embeddings-v2-small-en")


def embed(texts: list[str]) -> list[list[float]]:
    return [vector.tolist() for vector in embedder().embed([t or " " for t in texts], batch_size=4)]


class Hit(BaseModel):
    document_id: uuid.UUID
    document_name: str
    page: int
    snippet: str
    invoice_id: int | None
    invoice_number: str | None
    supplier_name: str | None
    invoice_date: date | None
    total: Decimal | None
    currency: str | None


def search(session: Session, query: str, filters: Filters, limit: int) -> list[Hit]:
    """Rank by keyword and by meaning, then join the two rankings (reciprocal rank fusion)."""
    scoped = any(value is not None for _, value in filters)
    scope = f"AND EXISTS (SELECT FROM invoices i WHERE {COVERS} AND {FILTERS})" if scoped else ""
    session.exec(text("SET LOCAL hnsw.iterative_scan = strict_order"))
    query = normalize("NFC", query.strip())
    near = 0 if EXACT.fullmatch(query) else NEAR
    params = {"query": query, "other": query.translate(OTHER_DIGITS), "vector": str(embed([query])[0]), "near": near}
    rows = session.exec(
        text(f"""
        WITH query AS (
            SELECT websearch_to_tsquery('simple', :query) || websearch_to_tsquery('simple', :other) AS words,
                   CAST(:vector AS halfvec(512)) AS meaning
        ),
        by_word AS (
            SELECT p.document_id, p.number, row_number() OVER (ORDER BY ts_rank_cd(p.search, words) DESC) AS place
            FROM pages p, query WHERE p.search @@ words {scope}
            ORDER BY place LIMIT 100
        ),
        nearest AS (
            SELECT p.document_id, p.number, p.embedding <=> (SELECT meaning FROM query) AS distance
            FROM pages p WHERE p.embedding IS NOT NULL {scope}
            ORDER BY p.embedding <=> (SELECT meaning FROM query) LIMIT 50
        ),
        by_meaning AS (
            SELECT document_id, number, row_number() OVER (ORDER BY distance) AS place
            FROM nearest WHERE distance < :near
        ),
        ranked AS (
            SELECT document_id, number, coalesce(1.0 / (60 + w.place), 0) + coalesce(1.0 / (60 + m.place), 0) AS score
            FROM by_word w FULL JOIN by_meaning m USING (document_id, number)
            ORDER BY score DESC LIMIT :limit
        )
        SELECT r.document_id, d.name AS document_name, r.number AS page, i.id AS invoice_id, i.invoice_number,
               i.supplier_name, i.invoice_date, i.total, i.currency,
               CASE WHEN p.search @@ words
                   THEN ts_headline('simple', p.text, words, 'StartSel=⟦, StopSel=⟧, MaxWords=24, MinWords=12')
                   ELSE left(coalesce(goods, p.text), 200)
               END AS snippet
        FROM ranked r CROSS JOIN query
        JOIN pages p USING (document_id, number)
        JOIN documents d ON d.id = r.document_id
        LEFT JOIN LATERAL (
            SELECT i.* FROM invoices i
            WHERE {COVERS} AND {FILTERS}
            ORDER BY to_tsvector(
                'simple', concat_ws(' ', i.invoice_number, i.supplier_name, i.customer_name, i.line_items::text)
            ) @@ words DESC, i.id
            LIMIT 1
        ) i ON true
        LEFT JOIN LATERAL (
            SELECT string_agg(DISTINCT line ->> 'description', ', ') AS goods
            FROM jsonb_array_elements(i.line_items) line
        ) lines ON true
        ORDER BY r.score DESC
        """),
        params=filters.params() | params | {"limit": limit},
    )
    return [Hit.model_validate(row, from_attributes=True) for row in rows]
