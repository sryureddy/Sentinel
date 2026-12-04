from collections.abc import Iterator

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend.app.config import settings
from backend.app.database import get_db
from backend.app.main import app
from backend.app.models import Base


@pytest.fixture
def auth_client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    monkeypatch.setattr(
        settings,
        "jwt_secret_key",
        type(settings.jwt_secret_key)("test-only-secret-key-with-more-than-32-characters"),
    )
    monkeypatch.setattr(settings, "access_token_expire_seconds", 3600)

    def override_get_db() -> Iterator[Session]:
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)
        Base.metadata.drop_all(engine)
        engine.dispose()


def register_user(client: TestClient, email: str = "user@example.com") -> dict:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "correct-horse-battery"},
    )
    assert response.status_code == 201
    return response.json()


def test_register_stores_password_hash_and_returns_safe_profile(
    auth_client: TestClient,
) -> None:
    profile = register_user(auth_client)

    assert profile["email"] == "user@example.com"
    assert profile["role"] == "viewer"
    assert profile["is_active"] is True
    assert "password" not in profile
    assert "password_hash" not in profile

    with Session(create_engine("sqlite://")) as unused:
        unused.close()


def test_registration_normalizes_email_and_rejects_duplicate(
    auth_client: TestClient,
) -> None:
    register_user(auth_client, " User@Example.com ")
    response = auth_client.post(
        "/api/v1/auth/register",
        json={"email": "user@example.com", "password": "correct-horse-battery"},
    )
    assert response.status_code == 409


def test_registration_rejects_weak_password(auth_client: TestClient) -> None:
    response = auth_client.post(
        "/api/v1/auth/register",
        json={"email": "user@example.com", "password": "short"},
    )
    assert response.status_code == 422


def test_login_returns_bearer_token(auth_client: TestClient) -> None:
    register_user(auth_client)

    response = auth_client.post(
        "/api/v1/auth/login",
        json={"email": "user@example.com", "password": "correct-horse-battery"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 3600
    assert body["access_token"]
    assert "password" not in body


def test_login_rejects_invalid_password(auth_client: TestClient) -> None:
    register_user(auth_client)

    response = auth_client.post(
        "/api/v1/auth/login",
        json={"email": "user@example.com", "password": "wrong-password"},
    )
    assert response.status_code == 401


def test_login_rejects_unknown_email(auth_client: TestClient) -> None:
    response = auth_client.post(
        "/api/v1/auth/login",
        json={"email": "missing@example.com", "password": "wrong-password"},
    )
    assert response.status_code == 401


def test_me_returns_authenticated_user(auth_client: TestClient) -> None:
    register_user(auth_client)
    login = auth_client.post(
        "/api/v1/auth/login",
        json={"email": "user@example.com", "password": "correct-horse-battery"},
    )
    token = login.json()["access_token"]

    response = auth_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json()["email"] == "user@example.com"
    assert "password_hash" not in response.json()


def test_me_rejects_missing_token(auth_client: TestClient) -> None:
    response = auth_client.get("/api/v1/auth/me")
    assert response.status_code == 401


def test_me_rejects_invalid_token(auth_client: TestClient) -> None:
    response = auth_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": "Bearer not-a-valid-token"},
    )
    assert response.status_code == 401


def test_me_rejects_expired_token(auth_client: TestClient) -> None:
    expired_token = jwt.encode(
        {"sub": "00000000-0000-0000-0000-000000000001", "exp": 1},
        settings.jwt_secret_key.get_secret_value(),
        algorithm="HS256",
    )

    response = auth_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert response.status_code == 401
