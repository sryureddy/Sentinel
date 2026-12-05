# #75 Containerize the backend with Gitleaks

## Acceptance criteria

- [x] `docker compose up` starts the DB and the API (`docker compose up -d --build --wait`; both report healthy)
- [x] A scan works inside the container (`scripts/container-smoke-test.sh`: real Gitleaks scan of a mounted repository)
- [x] The image builds in CI (`container` job in `.github/workflows/backend-ci.yml`)
- [x] README updated ("Run the backend with Docker")

## Files

| File | Purpose |
|---|---|
| `backend/Dockerfile` | Multi-stage image: verified Gitleaks download, uv dependency install, slim runtime |
| `backend/docker-entrypoint.sh` | Runs `alembic upgrade head` (unless `RUN_MIGRATIONS=false`), then the command |
| `docker-compose.yml` | `db` gains a healthcheck; new `backend` service |
| `.dockerignore` | Keeps the build context to `pyproject.toml`, `uv.lock`, `alembic.ini` and `backend/` |
| `.gitattributes` | `*.sh` stays LF on Windows checkouts, or the entrypoint breaks in Linux |
| `repos/.gitkeep`, `.gitignore` | Default directory mounted as `/repos`; its contents are ignored |
| `scripts/container-smoke-test.sh` | End-to-end check against a running stack, used locally and in CI |

## Image

- **Gitleaks 8.30.1**, the version CI pins. The release tarball is checked against its
  published SHA-256 (amd64 and arm64) before extraction; any other architecture fails the build.
  Keep `GITLEAKS_VERSION` in the Dockerfile and the CI workflow in step.
- **Dependencies** come from `uv.lock` (`uv sync --frozen --no-dev --no-install-project`) with
  uv 0.12.3, copied from `ghcr.io/astral-sh/uv:0.12.3`. Builder and runtime use the same
  `python:3.13-slim-bookworm` base, so the virtualenv's interpreter path matches.
- **Runtime** has `git` (Gitleaks' git mode shells out to it), runs as `sentinel` (uid/gid
  10001) and is about 450 MB.
- **Healthcheck** passes only when `/health` returns `status: ok`, which needs the database.
- **One uvicorn worker**: startup recovery of interrupted scans (#65) assumes one process.

## Decisions

- **`safe.directory '*'`**. A bind-mounted repository is owned by a host user, not the container
  user, and git refuses to read it otherwise. The cost is that a repository's local git config
  is honoured during a scan, so only trusted repositories should be mounted. The README says so.
- **Read-only mount at `/repos`** and `SCAN_ALLOWED_BASE_DIRS=/repos`: the scan safety checks
  (#89) only accept targets under it. `SENTINEL_REPOS_DIR` picks another host directory.
- **Migrations on start**, the simplest way to make `docker compose up` work. They can be turned
  off for deployments that migrate as a separate step.
- **`.env` is optional** (`env_file` with `required: false`, Compose 2.24+). Compose sets
  `DATABASE_URL` and `SCAN_ALLOWED_BASE_DIRS`, which win over `.env`.

## Verification (local, Docker 29.1.3, Compose 2.40.3)

- `docker compose build backend`: builds. The Gitleaks checksum step passes.
- Fresh stack (separate Compose project, new volume): `up --wait` reports db and backend healthy.
  All migrations run, up to `f3b9d6a2c4e1`, and `/health` returns
  `{"status":"ok","database":"connected"}`.
- `scripts/container-smoke-test.sh`: scan `completed` with 1 finding, the `.env` finding is
  listed, and the synthetic key appears in no response. Output: `PASS`.
- In the container: `id` shows uid 10001 (`sentinel`), `gitleaks version` shows 8.30.1, git is 2.39.5.

The CI `container` job has not run yet; it runs on the PR.

## Known issue: a database left with only `alembic_version`

If the app tables are dropped but `alembic_version` is left in place, `alembic upgrade head`
fails with `relation "findings" does not exist` and the container restarts in a loop. That
database is inconsistent; the image is not at fault. Recreate the volume
(`docker compose down -v`) or drop `alembic_version` so migrations start from scratch.

The usual cause is the test suite: several tests call `Base.metadata.drop_all` against the
same `sentinel` database on `localhost:5433`. That drops the app tables but not `alembic_version`.
Running `pytest` while the container stack shares that database breaks it. Giving the tests their
own database would fix it, but that is outside this issue. CI is not affected: the `container`
job runs on its own runner with a fresh volume.
