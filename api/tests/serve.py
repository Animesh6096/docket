"""The whole app for the browser tests: a fresh test database, sample files, the API and a worker."""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

import uvicorn

from app.config import settings
from evals.samples import make_dataset
from tests.conftest import reset

if __name__ == "__main__":
    settings.data_dir = Path(tempfile.mkdtemp())
    make_dataset(Path(sys.argv[1]))
    reset()
    names = ("database_url", "admin_email", "admin_password", "llm_model", "data_dir")
    env = os.environ | {name.upper(): str(getattr(settings, name)) for name in names}
    worker = subprocess.Popen([sys.executable, "-m", "app.tasks"], env=env)
    try:
        uvicorn.run("app.main:app", port=8100, log_level="warning")
    finally:
        worker.terminate()
