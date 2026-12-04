# #70 Role-based access control on API endpoints

## Acceptance criteria

- [x] Unauthenticated requests rejected (401 on every target, scan, finding and user endpoint)
- [x] Role permissions enforced and tested (`tests/backend/test_rbac.py`, real tokens)
- [x] Audit events show the real actor (the authenticated user's email)
- [x] Permission matrix documented (below)

## Permission matrix

The matrix is defined once, in `backend/app/auth/roles.py` (`ROLE_PERMISSIONS`). Routes
ask for a permission, never for a role.

| Permission | Endpoints | viewer | analyst | admin |
|---|---|:-:|:-:|:-:|
| `read` | `GET /targets`, `/targets/{id}`, `/scans`, `/scans/{id}`, `/findings`, `/findings/summary`, `/findings/{id}`, `/findings/{id}/events` | ✓ | ✓ | ✓ |
| `scans:start` | `POST /scans` | | ✓ | ✓ |
| `findings:triage` | `PATCH /findings/{id}/status`, `PATCH /findings/{id}/owner`, `POST /findings/{id}/notes` | | ✓ | ✓ |
| `targets:manage` | `POST /targets` | | | ✓ |
| `users:manage` | `GET /users`, `PATCH /users/{id}/role` | | | ✓ |

These stay public: `GET /health`, `GET /api/v1/version`, `POST /auth/register` and
`POST /auth/login`. `GET /auth/me` needs a token but no permission.

| Situation | Response |
|---|---|
| No token, or an invalid, expired or deactivated user's token | `401 {"detail": "Not authenticated"}` or `"Invalid or expired authentication token"`, with `WWW-Authenticate: Bearer` |
| Valid token, role lacks the permission | `403 {"detail": "Insufficient permissions"}` |
| Role not in the matrix (e.g. a leftover `"user"`) | 403 on everything; unknown roles grant nothing |

## Roles and accounts

- **Self-registration stays open** and creates a `viewer` (was `"user"` in #61).
- **Migration `f3b9d6a2c4e1`** converts existing `"user"` accounts to `viewer`. The
  downgrade turns viewers and analysts back into `"user"` and keeps admins (lossy).
- **First admin:** `uv run python -m backend.scripts.manage_users create <email> --role admin`.
  The script prompts for the password without echoing it, or reads it from
  `--password-stdin`. The password is never taken as an argument. `set-role <email> <role>`
  changes an existing account.
- **Afterwards:** admins use `GET /api/v1/users` and `PATCH /api/v1/users/{id}/role`
  (`{"role": "analyst"}`). Admins cannot change their own role (409), so the last admin
  cannot lock everyone out by accident.
- A role change applies on the user's **next request**. The token holds only the user id,
  and `get_current_user` loads the role from the database every time.

## Files

| File | Responsibility |
|---|---|
| `backend/app/auth/roles.py` | `Role`, `Permission`, `ROLE_PERMISSIONS`, `has_permission` |
| `backend/app/auth/dependencies.py` | `require_permission(permission)` (401/403), shared `AUTH_RESPONSES` for OpenAPI |
| `backend/app/api/v1/{targets,scans,findings}.py` | Router-level `read`; write routes require their permission; finding writes pass `actor=user.email` |
| `backend/app/api/v1/users.py` | Admin user list and role change |
| `backend/app/api/v1/auth.py`, `models/user.py` | Default role is `viewer` |
| `backend/alembic/versions/f3b9d6a2c4e1_replace_user_role_with_viewer.py` | Data migration |
| `backend/scripts/manage_users.py` | `create` / `set-role` CLI |
| `frontend/src/api/schema.d.ts` | Regenerated (security scheme, 401/403 responses, `/users`) |
| `tests/conftest.py`, `tests/auth_helpers.py` | `admin_user` fixture; user, login and bearer-header helpers |

## Execution flow

`PATCH /findings/{id}/status` with `Authorization: Bearer <jwt>`:

1. Router dependency `require_permission(READ)` → `get_current_user` decodes the token,
   loads the user and rejects a missing or inactive one (401).
2. Route dependency `require_permission(FINDING_TRIAGE)` reuses the same user (FastAPI
   caches `get_current_user` within one request) and checks the role (403).
3. `FindingService.change_status(..., actor=user.email)` writes the status and an event
   whose `actor` is the email, in one transaction.

## Design decisions

- **Permissions, not role checks, in routes.** Changing what a role may do touches one
  dictionary.
- **Registering targets is admin-only.** A target decides which server paths get scanned
  (inside `SCAN_ALLOWED_BASE_DIRS`), which is more sensitive than starting a scan of a
  target that is already registered.
- **Actor is the email.** It is readable in the timeline. Accounts have no email-change
  feature, so it is stable. Older events keep `"system"`.
- **Tests:** the existing endpoint tests opt in to `admin_user`
  (`pytestmark = pytest.mark.usefixtures("admin_user")`), which overrides
  `get_current_user`. They test endpoint behavior, not access. Access control is tested
  with real login and JWT in `test_rbac.py`, and the e2e tests now log in for real.

## Verification

```
uv run python -m ruff check . && uv run python -m ruff format --check .
uv run python -m pytest -q          # 631 passed, 1 skipped (Postgres on localhost:5433)
cd frontend && npm run check:api -- <openapi.json> && npm run typecheck && npm run lint
npx vitest run                      # 158 passed
# scratch database: upgrade to e8a4c1f7b2d9, insert a "user" row, upgrade head → viewer;
# alembic check (no drift); downgrade -1 → "user"; upgrade head;
# manage_users create --role admin --password-stdin; set-role → analyst
```

Tests:

- `tests/backend/test_rbac.py`: 401 on every protected endpoint, invalid or deactivated
  token, public endpoints, every role against every endpoint, unknown role, audit actors,
  users API (list, promote then immediate effect, self-change 409, 404/422)
- `tests/backend/test_manage_users.py`: create (stdin and prompt), default role,
  validation, duplicates, set-role, unknown user or role
- `tests/e2e/test_git_scan_slice.py`: logs in as an admin through `/auth/login`

`test_rbac.py` takes about 30 s because each login runs Argon2 hashing.

## Limitations and follow-ups

- **Frontend:** the pages call the protected API, so they need a token. The client
  already attaches one and handles 401 centrally (`frontend/src/api/auth.ts`). The login
  page that sets it is #74 (sryureddy). Mock mode is unaffected.
- No refresh tokens or token revocation. Deactivating a user takes effect immediately
  because the user is loaded on every request.
- No per-object permissions, e.g. restricting analysts to targets they own.
- The service still logs the actor on status changes, so emails appear in application
  logs.

## Concepts to study later

- FastAPI dependency caching within a request; router-level vs route-level dependencies
- 401 vs 403 semantics and the `WWW-Authenticate` header
- Why roles are read from the database instead of being embedded in the JWT
- Data migrations in Alembic and lossy downgrades
