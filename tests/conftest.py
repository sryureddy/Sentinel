"""Shared test fixtures."""

from collections.abc import Iterator

import pytest

from backend.app.auth.dependencies import get_current_user
from backend.app.auth.roles import Role
from backend.app.main import app
from backend.app.models.user import User
from tests.auth_helpers import ADMIN_EMAIL, make_user


@pytest.fixture
def admin_user() -> Iterator[User]:
    """Authenticate every request as an admin without issuing a token.

    For tests about endpoint behaviour rather than access control. Opt in per module
    with ``pytestmark = pytest.mark.usefixtures("admin_user")``. Access control itself
    is tested with real tokens in ``tests/backend/test_rbac.py``.
    """
    user = make_user(Role.ADMIN, ADMIN_EMAIL)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        yield user
    finally:
        app.dependency_overrides.pop(get_current_user, None)
