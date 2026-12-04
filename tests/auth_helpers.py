"""Helpers for authenticating test requests."""

from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.auth.roles import Role
from backend.app.auth.security import hash_password
from backend.app.models.user import User

ADMIN_EMAIL = "admin@example.com"
PASSWORD = "correct-horse-battery"


def make_user(role: Role, email: str | None = None) -> User:
    """An in-memory user, for overriding ``get_current_user``."""
    return User(
        id=uuid4(),
        email=email or f"{role.value}@example.com",
        password_hash="not-used",
        role=role.value,
        is_active=True,
    )


def create_user(db: Session, role: Role, email: str | None = None) -> User:
    """Store a user who can log in with ``PASSWORD``."""
    user = User(
        email=email or f"{role.value}@example.com",
        password_hash=hash_password(PASSWORD),
        role=role.value,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)  # loaded attributes stay readable after the session closes
    return user


def bearer(client: TestClient, email: str) -> dict[str, str]:
    """Log in through the API and return the Authorization header."""
    response = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}
