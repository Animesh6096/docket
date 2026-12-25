FROM node:24-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim
ENV PATH=/srv/api/.venv/bin:$PATH FASTEMBED_CACHE_PATH=/srv/models PYTHONUNBUFFERED=1
WORKDIR /srv/api
RUN useradd --create-home app && mkdir -p /srv/models /data && chown -R app /srv /data
USER app
COPY --chown=app api/pyproject.toml api/uv.lock ./
RUN uv sync --locked --no-dev --no-cache
COPY --chown=app api ./
# The OCR and embedding models become part of the image, so a new worker starts without downloading anything.
RUN SECRET_KEY=only-used-while-building-the-image ADMIN_EMAIL=build ADMIN_PASSWORD=only-for-the-build \
    python -c "from app import readers, search; readers.ocr_engine(); search.embedder()"
COPY --from=web /web/dist /srv/web/dist
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
