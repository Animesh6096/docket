"""Does search by meaning find pages that share no word with the query? Run after loading the synthetic set."""

import json
from pathlib import Path

from sqlmodel import Session, col, select

from app.db import engine
from app.models import Page
from app.search import Filters, search

QUERIES = {  # none of these words is printed on any page
    "frozen fruit": "berries",
    "desk seating furniture": "chair",
    "network cabling": "Network cable",
    "lighting": "LED panel",
    "legal agreement check": "Contract review",
    "caffeine drink ingredients": "Coffee beans",
    "power tools": "Cordless drill",
    "hand protection": "Safety gloves",
    "freight and shipping": "Pallet delivery",
    "printer sheets": "copy paper",
}
NONSENSE = ["quantum physics lecture", "weather in Paris", "pizza recipe", "football scores", "history of Rome"]


def measure(top: int = 5) -> dict:
    with Session(engine) as session:
        pages = session.exec(select(Page).where(col(Page.source).is_not(None))).all()
        text = {(page.document_id, page.number): page.text for page in pages}
        rows = []
        for query, goods in QUERIES.items():
            hits = search(session, query, Filters(), top)
            right = sum(goods.casefold() in text[h.document_id, h.page].casefold() for h in hits)
            chance = sum(goods.casefold() in t.casefold() for t in text.values()) / len(text)
            rows.append({"query": query, "hits": len(hits), "right": right, "chance": round(chance, 2)})
        noise = {query: len(search(session, query, Filters(), top)) for query in NONSENSE}
    found, right = sum(r["hits"] for r in rows), sum(r["right"] for r in rows)
    chance = sum(r["chance"] for r in rows) / len(rows)
    return {"precision": right / max(1, found), "chance": chance, "queries": rows, "off_topic_hits": noise}


if __name__ == "__main__":
    result = measure()
    Path("evals/results/search.json").write_text(json.dumps(result, indent=1))
    print(json.dumps(result, indent=1))
