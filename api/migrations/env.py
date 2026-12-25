from alembic import context
from sqlmodel import SQLModel

from app import models  # noqa: F401 - registers the tables
from app.db import engine

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=SQLModel.metadata)
    with context.begin_transaction():
        context.run_migrations()
