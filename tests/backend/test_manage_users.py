import io
from collections.abc import Iterator

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.auth.security import verify_password
from backend.app.models.base import Base
from backend.app.models.user import User
from backend.scripts.manage_users import main

PASSWORD = "correct-horse-battery"


@pytest.fixture
def session_factory() -> Iterator[sessionmaker[Session]]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    try:
        yield sessionmaker(bind=engine)
    finally:
        engine.dispose()


def run(session_factory, *argv: str, stdin: str = "") -> int:  # type: ignore[no-untyped-def]
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("sys.stdin", io.StringIO(stdin))
        return main(list(argv), session_factory=session_factory)


def stored(session_factory, email: str) -> User | None:  # type: ignore[no-untyped-def]
    with session_factory() as db:
        return db.scalar(select(User).where(User.email == email))


def test_create_admin_from_stdin(session_factory, capsys) -> None:  # type: ignore[no-untyped-def]
    code = run(
        session_factory,
        "create",
        " Admin@Example.com ",
        "--role",
        "admin",
        "--password-stdin",
        stdin=PASSWORD + "\n",
    )

    user = stored(session_factory, "admin@example.com")
    assert code == 0
    assert user is not None and user.role == "admin" and user.is_active
    assert verify_password(PASSWORD, user.password_hash)
    assert PASSWORD not in capsys.readouterr().out


def test_create_defaults_to_viewer(session_factory) -> None:  # type: ignore[no-untyped-def]
    run(session_factory, "create", "v@example.com", "--password-stdin", stdin=PASSWORD)

    assert stored(session_factory, "v@example.com").role == "viewer"


def test_create_prompts_for_matching_passwords(session_factory, monkeypatch, capsys) -> None:  # type: ignore[no-untyped-def]
    answers = iter([PASSWORD, "something-else"])
    monkeypatch.setattr("getpass.getpass", lambda prompt: next(answers))

    code = run(session_factory, "create", "a@example.com")

    assert code == 1
    assert "passwords do not match" in capsys.readouterr().err
    assert stored(session_factory, "a@example.com") is None


@pytest.mark.parametrize(
    ("email", "password", "message"),
    [("not-an-email", PASSWORD, "invalid email"), ("a@example.com", "short", "invalid password")],
)
def test_create_validates_input(session_factory, capsys, email, password, message) -> None:  # type: ignore[no-untyped-def]
    code = run(session_factory, "create", email, "--password-stdin", stdin=password)

    assert code == 1
    assert message in capsys.readouterr().err


def test_create_rejects_duplicate_email(session_factory, capsys) -> None:  # type: ignore[no-untyped-def]
    run(session_factory, "create", "a@example.com", "--password-stdin", stdin=PASSWORD)

    code = run(session_factory, "create", "a@example.com", "--password-stdin", stdin=PASSWORD)

    assert code == 1
    assert "already exists" in capsys.readouterr().err


def test_set_role(session_factory) -> None:  # type: ignore[no-untyped-def]
    run(session_factory, "create", "a@example.com", "--password-stdin", stdin=PASSWORD)

    assert run(session_factory, "set-role", "A@example.com", "analyst") == 0
    assert stored(session_factory, "a@example.com").role == "analyst"


def test_set_role_for_unknown_user(session_factory, capsys) -> None:  # type: ignore[no-untyped-def]
    assert run(session_factory, "set-role", "ghost@example.com", "admin") == 1
    assert "no user" in capsys.readouterr().err


def test_unknown_role_is_rejected(session_factory) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(SystemExit):
        run(session_factory, "set-role", "a@example.com", "superuser")
