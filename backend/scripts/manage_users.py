"""Create users and change their roles from the command line.

Bootstraps the first admin, which the API cannot do because changing roles requires an
admin token:

    uv run python -m backend.scripts.manage_users create admin@example.com --role admin
    uv run python -m backend.scripts.manage_users set-role analyst@example.com analyst

``create`` prompts for the password without echoing it. ``--password-stdin`` reads it
from standard input instead, for automation. The password never appears in arguments.
"""

from __future__ import annotations

import argparse
import getpass
import sys
from collections.abc import Callable

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.api.v1.schemas.auth import RegisterRequest
from backend.app.auth.roles import DEFAULT_ROLE, Role
from backend.app.auth.security import hash_password
from backend.app.database import SessionLocal
from backend.app.models.user import User


class CommandError(Exception):
    """A user-facing failure. The message is printed as is."""


def create_user(db: Session, email: str, password: str, role: Role) -> User:
    try:
        request = RegisterRequest(email=email, password=password)
    except ValidationError as exc:
        fields = ", ".join(str(error["loc"][0]) for error in exc.errors())
        raise CommandError(f"invalid {fields}") from None

    user = User(
        email=request.email,
        password_hash=hash_password(request.password),
        role=role.value,
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise CommandError(f"a user with email {request.email} already exists") from None
    return user


def set_role(db: Session, email: str, role: Role) -> User:
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None:
        raise CommandError(f"no user with email {email}")
    user.role = role.value
    db.commit()
    return user


def read_password(from_stdin: bool) -> str:
    if from_stdin:
        return sys.stdin.readline().rstrip("\r\n")
    password = getpass.getpass("Password: ")
    if getpass.getpass("Repeat password: ") != password:
        raise CommandError("passwords do not match")
    return password


def main(
    argv: list[str] | None = None,
    session_factory: Callable[[], Session] = SessionLocal,
) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    roles = [role.value for role in Role]

    create = commands.add_parser("create", help="create a user")
    create.add_argument("email")
    create.add_argument("--role", choices=roles, default=DEFAULT_ROLE.value)
    create.add_argument("--password-stdin", action="store_true")

    change = commands.add_parser("set-role", help="change an existing user's role")
    change.add_argument("email")
    change.add_argument("role", choices=roles)

    args = parser.parse_args(argv)
    try:
        with session_factory() as db:
            if args.command == "create":
                password = read_password(args.password_stdin)
                user = create_user(db, args.email, password, Role(args.role))
                print(f"Created {user.email} with role {user.role}")
            else:
                user = set_role(db, args.email, Role(args.role))
                print(f"{user.email} now has role {user.role}")
    except CommandError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
