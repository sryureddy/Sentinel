"""Role-based access control with real tokens (#70).

Every protected endpoint is called as each role and without a token. An allowed call
may still fail for other reasons (404, 422, ...); these tests only check that it is
not rejected with 401 or 403.
"""

from collections.abc import Iterator
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.api.v1.scans import get_finding_recorder, get_scan_store, get_scanner_registry
from backend.app.api.v1.targets import get_target_store
from backend.app.auth.roles import ROLE_PERMISSIONS, Permission, Role, has_permission
from backend.app.config import settings
from backend.app.database import get_db
from backend.app.main import app
from backend.app.models.base import Base
from backend.app.models.finding import Finding, FindingSource, FindingStatus, Severity
from backend.app.models.secret import Secret, SecretType
from backend.app.models.user import User
from backend.app.scans.configuration import ScannerRegistry
from backend.app.scans.service import NullFindingRecorder
from backend.app.scans.store import InMemoryScanStore
from backend.app.targets.store import InMemoryTargetStore
from tests.auth_helpers import bearer, create_user

MISSING = "00000000-0000-0000-0000-000000000000"
TARGET = {"id": "repo", "provider": "generic_git", "url": "/srv/repos/repo"}

READS = [
    ("GET", "/api/v1/targets", None),
    ("GET", "/api/v1/targets/repo", None),
    ("GET", "/api/v1/scans", None),
    ("GET", f"/api/v1/scans/{MISSING}", None),
    ("GET", "/api/v1/findings", None),
    ("GET", "/api/v1/findings/summary", None),
    ("GET", f"/api/v1/findings/{MISSING}", None),
    ("GET", f"/api/v1/findings/{MISSING}/events", None),
]
WRITES: list[tuple[Permission, str, str, dict | None]] = [
    (Permission.TARGET_MANAGE, "POST", "/api/v1/targets", TARGET),
    (Permission.SCAN_START, "POST", "/api/v1/scans", {"target_id": "repo"}),
    (
        Permission.FINDING_TRIAGE,
        "PATCH",
        f"/api/v1/findings/{MISSING}/status",
        {"status": "confirmed"},
    ),
    (Permission.FINDING_TRIAGE, "PATCH", f"/api/v1/findings/{MISSING}/owner", {"owner": "team"}),
    (Permission.FINDING_TRIAGE, "POST", f"/api/v1/findings/{MISSING}/notes", {"note": "rotate"}),
    (Permission.USER_MANAGE, "GET", "/api/v1/users", None),
    (Permission.USER_MANAGE, "PATCH", f"/api/v1/users/{MISSING}/role", {"role": "viewer"}),
]
PROTECTED = [*READS, *[(method, path, body) for _, method, path, body in WRITES]]


@pytest.fixture
def session_factory() -> Iterator[sessionmaker[Session]]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    try:
        yield sessionmaker(bind=engine, expire_on_commit=False)
    finally:
        engine.dispose()


@pytest.fixture
def client(session_factory, monkeypatch) -> Iterator[TestClient]:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(settings, "scan_allowed_base_dirs", "/srv/repos")
    targets, scans = InMemoryTargetStore(), InMemoryScanStore()
    registry = ScannerRegistry({})

    def override_get_db() -> Iterator[Session]:
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_target_store] = lambda: targets
    app.dependency_overrides[get_scan_store] = lambda: scans
    app.dependency_overrides[get_scanner_registry] = lambda: registry
    app.dependency_overrides[get_finding_recorder] = NullFindingRecorder
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def users(session_factory) -> dict[Role, User]:  # type: ignore[no-untyped-def]
    with session_factory() as db:
        return {role: create_user(db, role) for role in Role}


def call(client: TestClient, method: str, path: str, body: dict | None, headers=None):  # type: ignore[no-untyped-def]
    return client.request(method, path, json=body, headers=headers or {})


# --- the permission matrix ------------------------------------------------------------


def test_permission_matrix() -> None:
    assert ROLE_PERMISSIONS == {
        Role.VIEWER: {Permission.READ},
        Role.ANALYST: {Permission.READ, Permission.SCAN_START, Permission.FINDING_TRIAGE},
        Role.ADMIN: set(Permission),
    }


def test_unknown_role_grants_nothing() -> None:
    assert not any(has_permission("user", permission) for permission in Permission)


# --- authentication -------------------------------------------------------------------


@pytest.mark.parametrize(("method", "path", "body"), PROTECTED)
def test_protected_endpoints_require_a_token(client: TestClient, method, path, body) -> None:  # type: ignore[no-untyped-def]
    response = call(client, method, path, body)

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_invalid_token_is_rejected(client: TestClient) -> None:
    response = client.get("/api/v1/findings", headers={"Authorization": "Bearer not-a-jwt"})

    assert response.status_code == 401


def test_deactivated_user_is_rejected(client: TestClient, users, session_factory) -> None:  # type: ignore[no-untyped-def]
    headers = bearer(client, users[Role.ADMIN].email)
    with session_factory() as db:
        db.get(User, users[Role.ADMIN].id).is_active = False
        db.commit()

    assert client.get("/api/v1/findings", headers=headers).status_code == 401


@pytest.mark.parametrize("path", ["/health", "/api/v1/version"])
def test_health_and_version_stay_public(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 200


def test_register_and_login_stay_public(client: TestClient) -> None:
    body = {"email": "new@example.com", "password": "correct-horse-battery"}

    registered = client.post("/api/v1/auth/register", json=body)
    logged_in = client.post("/api/v1/auth/login", json=body)

    assert registered.status_code == 201
    assert registered.json()["role"] == "viewer"
    assert logged_in.status_code == 200


# --- authorization --------------------------------------------------------------------


@pytest.mark.parametrize("role", list(Role))
@pytest.mark.parametrize(("method", "path", "body"), READS)
def test_every_role_can_read(client, users, role, method, path, body) -> None:  # type: ignore[no-untyped-def]
    response = call(client, method, path, body, bearer(client, users[role].email))

    assert response.status_code not in (401, 403)


@pytest.mark.parametrize("role", list(Role))
@pytest.mark.parametrize(("permission", "method", "path", "body"), WRITES)
def test_writes_follow_the_matrix(client, users, role, permission, method, path, body) -> None:  # type: ignore[no-untyped-def]
    response = call(client, method, path, body, bearer(client, users[role].email))

    if has_permission(role, permission):
        assert response.status_code not in (401, 403), response.text
    else:
        assert response.status_code == 403
        assert response.json() == {"detail": "Insufficient permissions"}


def test_unknown_role_is_forbidden(client: TestClient, session_factory) -> None:  # type: ignore[no-untyped-def]
    with session_factory() as db:
        legacy = create_user(db, Role.VIEWER, "legacy@example.com")
        db.get(User, legacy.id).role = "user"
        db.commit()

    response = client.get("/api/v1/findings", headers=bearer(client, legacy.email))

    assert response.status_code == 403


# --- audit actor ----------------------------------------------------------------------


def make_finding(session_factory) -> UUID:  # type: ignore[no-untyped-def]
    with session_factory() as db:
        secret = Secret(secret_type=SecretType.API_KEY, fingerprint=f"fp-{uuid4()}")
        db.add(secret)
        db.flush()
        finding = Finding(
            secret_id=secret.id,
            source=FindingSource.GIT,
            repository="org/repo",
            confidence=0.9,
            severity=Severity.HIGH,
            status=FindingStatus.DISCOVERED,
        )
        db.add(finding)
        db.commit()
        return finding.id


def test_audit_events_record_the_authenticated_user(client, users, session_factory) -> None:  # type: ignore[no-untyped-def]
    finding_id = make_finding(session_factory)
    analyst, admin = users[Role.ANALYST].email, users[Role.ADMIN].email
    base = f"/api/v1/findings/{finding_id}"

    assert (
        client.patch(
            f"{base}/status", json={"status": "confirmed"}, headers=bearer(client, analyst)
        ).status_code
        == 200
    )
    assert (
        client.patch(f"{base}/owner", json={"owner": "team"}, headers=bearer(client, admin))
    ).status_code == 200
    assert (
        client.post(f"{base}/notes", json={"note": "rotated"}, headers=bearer(client, analyst))
    ).status_code == 201

    events = client.get(f"{base}/events", headers=bearer(client, analyst)).json()["items"]
    assert [(event["type"], event["actor"]) for event in events] == [
        ("note_added", analyst),
        ("owner_changed", admin),
        ("status_changed", analyst),
    ]


# --- user administration --------------------------------------------------------------


def test_admin_lists_users(client, users) -> None:  # type: ignore[no-untyped-def]
    response = client.get("/api/v1/users", headers=bearer(client, users[Role.ADMIN].email))

    assert response.status_code == 200
    items = response.json()["items"]
    assert [item["email"] for item in items] == sorted(user.email for user in users.values())
    assert all("password_hash" not in item for item in items)


def test_admin_changes_a_role_and_it_applies_immediately(client, users) -> None:  # type: ignore[no-untyped-def]
    viewer = users[Role.VIEWER]
    viewer_headers = bearer(client, viewer.email)
    note = {"note": "rotate"}
    note_url = f"/api/v1/findings/{MISSING}/notes"
    assert client.post(note_url, json=note, headers=viewer_headers).status_code == 403

    response = client.patch(
        f"/api/v1/users/{viewer.id}/role",
        json={"role": "analyst"},
        headers=bearer(client, users[Role.ADMIN].email),
    )

    assert response.status_code == 200
    assert response.json()["role"] == "analyst"
    # The token is unchanged: the role is read from the database on every request.
    assert client.post(note_url, json=note, headers=viewer_headers).status_code == 404


def test_admin_cannot_change_own_role(client, users) -> None:  # type: ignore[no-untyped-def]
    admin = users[Role.ADMIN]

    response = client.patch(
        f"/api/v1/users/{admin.id}/role",
        json={"role": "viewer"},
        headers=bearer(client, admin.email),
    )

    assert response.status_code == 409


@pytest.mark.parametrize(
    ("user_id", "body", "expected"),
    [
        (MISSING, {"role": "analyst"}, 404),
        (MISSING, {"role": "superuser"}, 422),
        (MISSING, {"role": "analyst", "extra": 1}, 422),
        ("not-a-uuid", {"role": "analyst"}, 422),
    ],
)
def test_role_update_errors(client, users, user_id, body, expected) -> None:  # type: ignore[no-untyped-def]
    response = client.patch(
        f"/api/v1/users/{user_id}/role",
        json=body,
        headers=bearer(client, users[Role.ADMIN].email),
    )

    assert response.status_code == expected
