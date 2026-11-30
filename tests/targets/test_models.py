import json

import pytest
from pydantic import ValidationError

from backend.app.targets.models import RepositoryProvider, RepositoryTarget


def make_target(**overrides: object) -> RepositoryTarget:
    values: dict[str, object] = {
        "id": "repo-a",
        "provider": RepositoryProvider.GITHUB,
        "url": "https://github.com/org/repo-a.git",
        "default_branch": "main",
    }
    values.update(overrides)
    return RepositoryTarget(**values)


@pytest.mark.parametrize(
    ("provider", "url"),
    [
        (RepositoryProvider.GITHUB, "https://github.com/org/repo.git"),
        (RepositoryProvider.GITLAB, "https://gitlab.com/group/sub/repo"),
        (RepositoryProvider.BITBUCKET, "git@bitbucket.org:team/repo.git"),
        (RepositoryProvider.GENERIC_GIT, "ssh://git@git.example.com:2222/repo.git"),
    ],
)
def test_each_supported_provider(provider: RepositoryProvider, url: str) -> None:
    target = make_target(provider=provider, url=url)

    assert target.provider == provider
    assert target.url == url


def test_provider_accepts_string_value() -> None:
    assert make_target(provider="gitlab").provider == RepositoryProvider.GITLAB


def test_valid_repository_target() -> None:
    target = make_target()

    assert target.id == "repo-a"
    assert target.default_branch == "main"
    assert target.is_local is False


def test_invalid_provider() -> None:
    with pytest.raises(ValidationError):
        make_target(provider="sourceforge")


@pytest.mark.parametrize("field", ["id", "provider", "url"])
def test_missing_required_fields(field: str) -> None:
    values = {"id": "repo-a", "provider": "github", "url": "https://github.com/org/repo"}
    del values[field]

    with pytest.raises(ValidationError):
        RepositoryTarget(**values)


@pytest.mark.parametrize(
    "url",
    [
        "",
        "   ",
        "not a url",
        "relative/path/repo",
        "ftp://example.com/repo.git",
        "https://",
        "https://github.com",
        "https://github.com/",
        "https://github.com/org/repo?ref=main",
        "https://github.com/org/repo#readme",
        "https://github.com/org/repo\nmalicious",
        "https://github.com/org/my repo",
        "git@github.com:org/my repo.git",
        "/srv/git/repo\x00",
        "C:\\repos\\pro\nject",
    ],
)
def test_invalid_repository_url(url: str) -> None:
    with pytest.raises(ValidationError):
        make_target(url=url)


@pytest.mark.parametrize(
    "url",
    [
        "/srv/git/repo",
        "C:\\repos\\project",
        "C:\\Users\\first last\\repos\\project",
        "/home/first last/repo",
        "file:///srv/git/repo",
    ],
)
def test_local_repository_location(url: str) -> None:
    target = make_target(provider=RepositoryProvider.GENERIC_GIT, url=url)

    assert target.is_local is True


def test_default_branch_is_optional() -> None:
    target = make_target(default_branch=None)

    assert target.default_branch is None


def test_default_branch_omitted() -> None:
    target = RepositoryTarget(id="repo-a", provider="github", url="https://github.com/org/r")

    assert target.default_branch is None


@pytest.mark.parametrize("branch", ["main", "release/1.0", "feature/abc-123", "v2"])
def test_valid_default_branch(branch: str) -> None:
    assert make_target(default_branch=branch).default_branch == branch


@pytest.mark.parametrize(
    "branch",
    ["", "   ", "has space", "-leading", "trailing/", "a..b", "x.lock", "a~b", "a:b", "@"],
)
def test_invalid_default_branch(branch: str) -> None:
    with pytest.raises(ValidationError):
        make_target(default_branch=branch)


@pytest.mark.parametrize("target_id", ["repo-a", "Repo_1", "a", "org.repo-2", "x" * 128])
def test_valid_identifier(target_id: str) -> None:
    assert make_target(id=target_id).id == target_id


@pytest.mark.parametrize(
    "target_id",
    ["", "   ", "-repo", ".hidden", "repo/a", "../etc", "repo a", "repo;drop", "x" * 129],
)
def test_invalid_identifier(target_id: str) -> None:
    with pytest.raises(ValidationError):
        make_target(id=target_id)


def test_whitespace_is_stripped() -> None:
    target = make_target(id="  repo-a  ", default_branch=" main ")

    assert target.id == "repo-a"
    assert target.default_branch == "main"


def test_deterministic_serialization() -> None:
    first = make_target().to_safe_dict()
    second = make_target().to_safe_dict()

    assert first == second
    assert json.dumps(first) == json.dumps(second)
    assert first == {
        "id": "repo-a",
        "provider": "github",
        "url": "https://github.com/org/repo-a.git",
        "default_branch": "main",
    }


def test_round_trip_serialization() -> None:
    target = make_target()

    assert RepositoryTarget.model_validate(target.to_safe_dict()) == target


def test_target_is_immutable() -> None:
    target = make_target()

    with pytest.raises(ValidationError):
        target.url = "https://github.com/other/repo"


@pytest.mark.parametrize(
    "url",
    [
        "https://ghp_abcdef123456@github.com/org/repo.git",
        "https://user:password@github.com/org/repo.git",
        "http://oauth2:glpat-token@gitlab.com/group/repo.git",
        "ssh://git:secret@git.example.com/repo.git",
        "user:token@github.com:org/repo.git",
    ],
)
def test_rejects_credentials_in_url(url: str) -> None:
    with pytest.raises(ValidationError) as exc_info:
        make_target(url=url)

    assert "credentials" in str(exc_info.value)


@pytest.mark.parametrize("field", ["token", "password", "access_token", "credentials"])
def test_rejects_credential_fields(field: str) -> None:
    with pytest.raises(ValidationError):
        make_target(**{field: "super-secret"})


def test_serialization_has_no_credential_fields() -> None:
    data = make_target().to_safe_dict()

    assert set(data) == {"id", "provider", "url", "default_branch"}
