# syntax=docker/dockerfile:1
FROM python:3.12-slim AS base
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TZ=Asia/Kolkata
WORKDIR /app
RUN pip install --no-cache-dir uv

FROM base AS dev
# Source must exist before an editable (`-e`) install — hatchling's editable
# backend records the package's actual files at install time, so installing
# against a pyproject.toml with no src/ yet (the usual copy-manifest-first
# caching trick) produces an editable install that can never see `finmanage`.
# docker-compose.yml bind-mounts this whole directory over /app at runtime
# anyway, so there's little dependency-cache benefit being traded away here.
COPY . .
RUN uv pip install --system --no-cache -e ".[ingest,tts]" && \
    uv pip install --system --no-cache pytest pytest-asyncio ruff mypy vcrpy
EXPOSE 8000
CMD ["uvicorn", "finmanage.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]

FROM base AS prod
COPY pyproject.toml ./
RUN uv pip install --system --no-cache ".[ingest,tts]"
COPY src ./src
RUN uv pip install --system --no-cache --no-deps .
EXPOSE 8000
CMD ["uvicorn", "finmanage.main:app", "--host", "0.0.0.0", "--port", "8000"]
