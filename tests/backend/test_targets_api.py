from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from backend.app.api.v1.targets import get_target_store
from backend.app.main import app
from backend.app.targets.models import RepositoryProvider, RepositoryTarget
from backend.app.targets.store import InMemoryTargetStore, TargetAlreadyExistsError

pytestmark = pytest.mark.usefixtures("admin_user")

TARGET = {
    "id": "payments-service",
    "provider": "github",
    "url": "https://github.com/acme/payments-service",
    "default_branch": "main",
}


@pytest.fixture
def client() -> Iterator[TestClient]:
    store = InMemoryTargetStore()
    app.dependency_overrides[get_target_store] = lambda: store
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_register_target(client: TestClient) -> None:
    response = client.post("/api/v1/targets", json=TARGET)

    assert response.status_code == 201
    assert response.json() == TARGET
    assert response.headers["location"].endswith("/api/v1/targets/payments-service")


def test_get_registered_target(client: TestClient) -> None:
    client.post("/api/v1/targets", json=TARGET)

    response = client.get("/api/v1/targets/payments-service")

    assert response.status_code == 200
    assert response.json() == TARGET


def test_list_targets_is_ordered_by_id(client: TestClient) -> None:
    for target_id in ("zeta", "alpha"):
        client.post("/api/v1/targets", json={**TARGET, "id": target_id})

    response = client.get("/api/v1/targets")

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == ["alpha", "zeta"]


def test_list_targets_empty(client: TestClient) -> None:
    assert client.get("/api/v1/targets").json() == {"items": []}


def test_duplicate_target_returns_409(client: TestClient) -> None:
    client.post("/api/v1/targets", json=TARGET)

    response = client.post("/api/v1/targets", json={**TARGET, "url": "/srv/other"})

    assert response.status_code == 409
    assert client.get("/api/v1/targets/payments-service").json() == TARGET


def test_unknown_target_returns_404(client: TestClient) -> None:
    response = client.get("/api/v1/targets/missing")

    assert response.status_code == 404
    assert response.json() == {"detail": "Target not found"}


@pytest.mark.parametrize(
    "overrides",
    [
        {"id": "org/repo"},
        {"id": ""},
        {"provider": "svn"},
        {"url": "https://user:token@github.com/acme/repo"},
        {"url": "https://ghp_token@github.com/acme/repo"},
        {"url": "ftp://example.com/repo"},
        {"url": "relative/path"},
        {"default_branch": "bad..branch"},
        {"extra": True},
    ],
)
def test_invalid_target_returns_422(client: TestClient, overrides: dict) -> None:
    response = client.post("/api/v1/targets", json={**TARGET, **overrides})

    assert response.status_code == 422
    assert client.get("/api/v1/targets").json() == {"items": []}


def test_rejected_credentials_are_not_echoed(client: TestClient) -> None:
    response = client.post(
        "/api/v1/targets",
        json={**TARGET, "url": "https://user:hunter2@github.com/acme/repo"},
    )

    assert response.status_code == 422
    assert "hunter2" not in response.text
    [error] = response.json()["detail"]
    assert set(error) == {"type", "loc", "msg"}
    assert error["loc"] == ["body", "url"]


def test_store_rejects_duplicate_ids() -> None:
    store = InMemoryTargetStore()
    target = RepositoryTarget(id="repo", provider=RepositoryProvider.GITHUB, url="/srv/repo")
    store.add(target)

    with pytest.raises(TargetAlreadyExistsError):
        store.add(target)
    assert store.get("repo") == target
    assert store.get("missing") is None
