.PHONY: setup dev test e2e eval types

setup: ## Install everything and prepare the database that DATABASE_URL points at
	cd api && uv sync && uv run alembic upgrade head
	cd web && npm ci && npm run build && npx playwright install chromium

dev: ## API on :8000, a worker, and the interface with live reload on :5173
	trap 'kill 0' EXIT; \
	(cd api && uv run uvicorn app.main:app --reload --port 8000) & \
	(cd api && uv run python -m app.tasks) & \
	(cd web && npm run dev)

test: ## Lint, types and backend tests, against the database named docintel_test
	cd api && uv run ruff check . && uv run ruff format --check . && uv run pytest
	cd web && npm run check

e2e: ## The whole app in a real browser
	cd web && npm run build && npm run e2e

eval: ## Accuracy on the labelled files. Add ARGS="--extractor api" to measure the model
	cd api && uv run python -m evals.samples && uv run python -m evals.run synthetic $(ARGS)

types: ## Rewrite the interface's types after a change to the API
	cd api && uv run python -c "import json; from app.main import app; open('../web/openapi.json', 'w').write(json.dumps(app.openapi(), indent=1) + '\\n')"
	cd web && npm run types
