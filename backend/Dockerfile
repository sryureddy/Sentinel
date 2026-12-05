# syntax=docker/dockerfile:1.7
#
# Sentinel backend image. Build from the repository root:
#
#     docker build -f backend/Dockerfile -t sentinel-backend .
#
# Stages: gitleaks (verified binary download) -> builder (uv, locked dependencies)
# -> runtime (slim Python, git, gitleaks, non-root user).

ARG PYTHON_VERSION=3.13
ARG UV_VERSION=0.12.3

# --- Gitleaks: pinned release, checksum verified -------------------------------------
FROM debian:bookworm-slim AS gitleaks

# Keep in step with GITLEAKS_VERSION in .github/workflows/backend-ci.yml.
ARG GITLEAKS_VERSION=8.30.1
ARG GITLEAKS_SHA256_AMD64=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
ARG GITLEAKS_SHA256_ARM64=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080
ARG TARGETARCH

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

RUN set -eu; \
    case "${TARGETARCH:-amd64}" in \
        amd64) asset=x64; sha256="${GITLEAKS_SHA256_AMD64}" ;; \
        arm64) asset=arm64; sha256="${GITLEAKS_SHA256_ARM64}" ;; \
        *) echo "unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    curl -fsSLo /tmp/gitleaks.tar.gz \
        "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_${asset}.tar.gz"; \
    echo "${sha256}  /tmp/gitleaks.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/gitleaks.tar.gz -C /usr/local/bin gitleaks; \
    gitleaks version

# --- Dependencies: installed from uv.lock into /app/.venv ----------------------------
FROM ghcr.io/astral-sh/uv:${UV_VERSION} AS uv

# Same base as the runtime stage, so the virtualenv's interpreter path matches.
FROM python:${PYTHON_VERSION}-slim-bookworm AS builder

COPY --from=uv /uv /usr/local/bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=0

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project

COPY alembic.ini ./
COPY backend ./backend

# --- Runtime ------------------------------------------------------------------------
FROM python:${PYTHON_VERSION}-slim-bookworm AS runtime

# git: gitleaks' "git" mode shells out to it to read repository history.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/* \
    # Mounted repositories are owned by a host user, not by the container user, and git
    # refuses to read such repositories by default. Trusting them means their
    # repository-local git config is honoured, so mount only repositories you trust.
    && git config --system --add safe.directory '*' \
    && groupadd --system --gid 10001 sentinel \
    && useradd --system --uid 10001 --gid sentinel --home-dir /home/sentinel --create-home sentinel

COPY --from=gitleaks /usr/local/bin/gitleaks /usr/local/bin/gitleaks
COPY --from=builder /app /app
COPY --chmod=0755 backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

ENV PATH="/app/.venv/bin:${PATH}" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app
USER sentinel:sentinel
EXPOSE 8000

# Healthy only when the API answers and reports its database as reachable.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD ["python", "-c", "import json, sys, urllib.request; r = urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4); sys.exit(0 if json.load(r).get('status') == 'ok' else 1)"]

ENTRYPOINT ["docker-entrypoint.sh"]
# One worker: startup recovery of interrupted scans (#65) assumes a single process.
CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000"]
