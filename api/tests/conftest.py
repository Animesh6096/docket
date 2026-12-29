"""Tests run against a real PostgreSQL and the real queue. Only the language model is replaced."""

import asyncio
import os
import random
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest

for name in ("SECRET_KEY", "ADMIN_EMAIL", "ADMIN_PASSWORD"):  # so the tests run without an .env file
    os.environ.setdefault(name, "only-for-the-tests-" + "x" * 32)

from app.config import settings  # noqa: E402

settings.database_url = os.environ.get("TEST_DATABASE_URL", settings.database_url + "_test")
# Tables go to a schema of their own. Emptying "public" would drop the vector extension, which only a superuser may add.
settings.database_url += "?options=-csearch_path%3Ddocket_test%2Cpublic"
settings.llm_model = "rules"
settings.admin_email, settings.admin_password = "reviewer@example.com", "a-password-for-tests"

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlmodel import Session  # noqa: E402

from app import auth, tasks  # noqa: E402
from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from evals.samples import make_dataset, make_invoice, make_pdf  # noqa: E402


@pytest.fixture(scope="session")
def samples(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("samples")
    make_dataset(folder)
    return folder


def reset() -> None:
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA IF EXISTS docket_test CASCADE; CREATE SCHEMA docket_test"))
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture(scope="session")
def database() -> None:
    reset()


@pytest.fixture
def session(database: None, tmp_path: Path) -> Iterator[Session]:
    settings.data_dir = tmp_path
    auth.attempts.clear()
    with Session(engine) as session:
        session.exec(text("TRUNCATE documents, users, deletions, procrastinate_jobs CASCADE"))
        session.commit()
        yield session


@pytest.fixture
def visitor(session: Session) -> Iterator[TestClient]:
    with TestClient(app) as client:
        yield client


@pytest.fixture
def client(visitor: TestClient) -> TestClient:
    body = {"email": settings.admin_email, "password": settings.admin_password}
    assert visitor.post("/api/login", json=body).status_code == 200
    return visitor


@pytest.fixture
def pdf(tmp_path: Path) -> Callable[..., Path]:
    """Write a one-invoice PDF. Keyword arguments replace fields of the invoice."""

    def write(name: str = "invoice.pdf", seed: int = 1, **fields) -> Path:
        return make_pdf(tmp_path / name, [make_invoice(random.Random(seed), "uk", lines=2) | fields])

    return write


def upload(client: TestClient, *paths: Path) -> list[dict]:
    response = client.post("/api/documents", files=[("files", (p.name, p.read_bytes())) for p in paths])
    assert response.status_code == 202, response.text
    return response.json()


def drain() -> None:
    """Run every waiting job, including the ones those jobs create."""

    async def run() -> None:
        async with tasks.queue.open_async():
            await tasks.queue.run_worker_async(wait=False, install_signal_handlers=False, listen_notify=False)

    asyncio.run(run())


def process(client: TestClient, *paths: Path) -> list[dict]:
    """Upload, work the queue until it is empty, and return the documents."""
    ids = [item["document"]["id"] for item in upload(client, *paths)]
    drain()
    return [client.get(f"/api/documents/{i}").json() for i in ids]


def invoices(client: TestClient, document: dict) -> list[dict]:
    return client.get("/api/invoices", params={"document_id": document["id"], "limit": 200}).json()["items"]
