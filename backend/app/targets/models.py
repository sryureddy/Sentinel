"""Domain model for Git repositories as Sentinel scan targets.

The model is intentionally independent of FastAPI and SQLAlchemy. It describes
*what* can be scanned; it does not clone, scan, or persist anything, and it never
carries repository credentials.
"""

from __future__ import annotations

import re
from enum import StrEnum
from pathlib import PurePosixPath, PureWindowsPath
from typing import Any
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

TARGET_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")

_REMOTE_URL_SCHEMES = frozenset({"https", "http", "ssh", "git"})
_SCP_LIKE_PATTERN = re.compile(
    r"^(?P<user>[A-Za-z0-9._-]+@)?(?P<host>[A-Za-z0-9.-]+):(?P<path>.+)$"
)
_INVALID_BRANCH_CHARS = re.compile(r"[\x00-\x20\x7f~^:?*\[\\]")


class RepositoryProvider(StrEnum):
    """Hosting provider of a Git repository. Extend as new providers are supported."""

    GITHUB = "github"
    GITLAB = "gitlab"
    BITBUCKET = "bitbucket"
    GENERIC_GIT = "generic_git"


class RepositoryTarget(BaseModel):
    """A Git repository that Sentinel can scan.

    ``url`` may be a remote URL (https/http/ssh/git or scp-like ``git@host:org/repo``),
    a ``file://`` URL, or an absolute local path. Embedded credentials are rejected.
    """

    model_config = ConfigDict(frozen=True, extra="forbid", str_strip_whitespace=True)

    id: str = Field(..., description="Stable identifier referenced by scan jobs/configurations")
    provider: RepositoryProvider
    url: str = Field(..., min_length=1, description="Repository URL or local location")
    default_branch: str | None = None

    @field_validator("id")
    @classmethod
    def validate_id(cls, value: str) -> str:
        if not TARGET_ID_PATTERN.fullmatch(value):
            raise ValueError(
                "target id must be 1-128 characters of letters, digits, '.', '_' or '-' "
                "and start with a letter or digit"
            )
        return value

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        _validate_repository_location(value)
        return value

    @field_validator("default_branch")
    @classmethod
    def validate_default_branch(cls, value: str | None) -> str | None:
        if value is None:
            return None
        _validate_branch_name(value)
        return value

    @property
    def is_local(self) -> bool:
        """Whether the target refers to a repository on the local filesystem."""
        return _is_local_location(self.url)

    def to_safe_dict(self) -> dict[str, Any]:
        """Deterministic, JSON-compatible representation safe for logs and API output."""
        return self.model_dump(mode="json")


def _is_local_location(value: str) -> bool:
    if value.lower().startswith("file://"):
        return True
    return PurePosixPath(value).is_absolute() or PureWindowsPath(value).is_absolute()


def _validate_repository_location(value: str) -> None:
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise ValueError("repository location must not contain control characters")

    if _is_local_location(value):
        # Spaces are legitimate in filesystem paths (e.g. "C:\Users\first last\repo").
        if value.lower().startswith("file://") and not urlsplit(value).path:
            raise ValueError("file URL must include a path")
        return

    if any(ch.isspace() for ch in value):
        raise ValueError("repository URL must not contain whitespace")

    if "://" in value:
        parts = urlsplit(value)
        if parts.scheme.lower() not in _REMOTE_URL_SCHEMES:
            raise ValueError(f"unsupported repository URL scheme: {parts.scheme!r}")
        if not parts.hostname:
            raise ValueError("repository URL must include a host")
        if parts.password is not None:
            raise ValueError("repository URL must not contain credentials")
        # Tokens are commonly embedded as the username for HTTP(S) remotes.
        if parts.scheme.lower() in {"https", "http"} and parts.username is not None:
            raise ValueError("repository URL must not contain credentials")
        if parts.path.strip("/") == "":
            raise ValueError("repository URL must include a repository path")
        if parts.query or parts.fragment:
            raise ValueError("repository URL must not contain a query string or fragment")
        return

    match = _SCP_LIKE_PATTERN.fullmatch(value)
    if match is None:
        raise ValueError("repository location must be a URL, scp-like Git address or absolute path")
    # e.g. "user:token@host:org/repo" parses as host="user", path="token@host:org/repo".
    if "@" in match.group("path"):
        raise ValueError("repository URL must not contain credentials")


def _validate_branch_name(value: str) -> None:
    """Subset of ``git check-ref-format`` rules sufficient to reject unsafe names."""
    if value == "":
        raise ValueError("default branch must not be empty")
    if len(value) > 255:
        raise ValueError("default branch must be at most 255 characters")
    if _INVALID_BRANCH_CHARS.search(value):
        raise ValueError("default branch contains invalid characters")
    if (
        value.startswith(("-", "/", "."))
        or value.endswith(("/", ".", ".lock"))
        or ".." in value
        or "//" in value
        or "@{" in value
        or value == "@"
    ):
        raise ValueError("default branch is not a valid Git branch name")
