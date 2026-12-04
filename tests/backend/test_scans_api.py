from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from backend.app.api.v1.scans import get_finding_recorder, get_scan_store, get_scanner_registry
from backend.app.api.v1.targets import get_target_store
from backend.app.config import settings
from backend.app.main import app
from backend.app.scanners.models import RawSecretType, ScanInput, ScannerMetadata, ScanResult
from backend.app.scans.configuration import ScannerRegistry
from backend.app.scans.models import ScanExecution, ScanExecutionStatus, ScanJob
from backend.app.scans.service import NullFindingRecorder
from backend.app.scans.store import InMemoryScanStore, ScanRecord
from backend.app.targets.models import RepositoryProvider, RepositoryTarget
from backend.app.targets.store import InMemoryTargetStore

pytestmark = pytest.mark.usefixtures("admin_user")

SECRET_VALUE = "AKIAIOSFODNN7EXAMPLE-super-secret"
REPOSITORY_PATH = "/srv/repos/private-checkout"
TARGET_ID = "private-checkout"


def make_result(location: str) -> ScanResult:
    return ScanResult(
        secret_type=RawSecretType.AWS_KEY,
        source=TARGET_ID,
        location=location,
        confidence=1.0,
        metadata=ScannerMetadata(scanner_name="fake", detection_method="aws-access-key"),
    )


class FakeScanner:
    def __init__(self, results: list[ScanResult] | None = None) -> None:
        self.results = results or []
        self.calls: list[ScanInput] = []

    def scan(self, scan_input: ScanInput) -> list[ScanResult]:
        self.calls.append(scan_input)
        return list(self.results)


class FailingScanner:
    calls: list[ScanInput] = []

    def scan(self, scan_input: ScanInput) -> list[ScanResult]:
        raise RuntimeError(f"gitleaks crashed in {REPOSITORY_PATH} reading {SECRET_VALUE}")


@pytest.fixture
def scanner() -> FakeScanner:
    return FakeScanner([make_result("config.py:10"), make_result(".env:3")])


@pytest.fixture
def targets() -> InMemoryTargetStore:
    store = InMemoryTargetStore()
    store.add(
        RepositoryTarget(id=TARGET_ID, provider=RepositoryProvider.GENERIC_GIT, url=REPOSITORY_PATH)
    )
    return store


@pytest.fixture
def scan_store() -> InMemoryScanStore:
    return InMemoryScanStore()


@pytest.fixture
def client(scanner, targets, scan_store, monkeypatch) -> Iterator[TestClient]:
    monkeypatch.setattr(settings, "scan_allowed_base_dirs", "/srv/repos")
    store = scan_store
    registry = ScannerRegistry({"git": lambda: scanner, "other": lambda: FakeScanner()})
    app.dependency_overrides[get_scan_store] = lambda: store
    app.dependency_overrides[get_scanner_registry] = lambda: registry
    app.dependency_overrides[get_target_store] = lambda: targets
    app.dependency_overrides[get_finding_recorder] = NullFindingRecorder
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def start_scan(client: TestClient, **overrides: object):
    body: dict[str, object] = {"target_id": TARGET_ID}
    body.update(overrides)
    return client.post("/api/v1/scans", json=body)


def test_start_scan_returns_accepted(client: TestClient) -> None:
    response = start_scan(client)

    assert response.status_code == 202
    body = response.json()
    assert set(body) == {"scan_id", "execution_id", "target_id", "status"}
    assert body["target_id"] == TARGET_ID
    assert body["status"] == "pending"
    UUID(body["scan_id"])
    UUID(body["execution_id"])


def test_start_scan_sets_location_header(client: TestClient) -> None:
    response = start_scan(client)

    scan_id = response.json()["scan_id"]
    assert response.headers["location"].endswith(f"/api/v1/scans/{scan_id}")


def test_scan_status_after_completion(client: TestClient) -> None:
    scan_id = start_scan(client).json()["scan_id"]

    response = client.get(f"/api/v1/scans/{scan_id}")

    assert response.status_code == 200
    body = response.json()
    assert body["scan_id"] == scan_id
    assert body["status"] == "completed"
    assert body["finding_count"] == 2
    assert body["started_at"] is not None
    assert body["completed_at"] is not None
    assert body["failed_at"] is None
    assert body["error"] is None


def test_start_scan_passes_target_and_options_to_scanner(
    client: TestClient, scanner: FakeScanner
) -> None:
    start_scan(client, options={"scan_history": True})

    [scan_input] = scanner.calls
    assert scan_input.target_id == TARGET_ID
    assert scan_input.extra == {
        "repository_url": REPOSITORY_PATH,
        "repository_path": REPOSITORY_PATH,
        "scan_history": True,
    }


def test_start_scan_runs_only_selected_scanners(client: TestClient, scanner: FakeScanner) -> None:
    response = start_scan(client, scanners=["other"])

    assert response.status_code == 202
    assert scanner.calls == []
    status = client.get(f"/api/v1/scans/{response.json()['scan_id']}").json()
    assert status["finding_count"] == 0


@pytest.mark.parametrize("scanner", [FakeScanner([])])
def test_scan_with_no_findings(client: TestClient) -> None:
    scan_id = start_scan(client).json()["scan_id"]

    body = client.get(f"/api/v1/scans/{scan_id}").json()

    assert body["status"] == "completed"
    assert body["finding_count"] == 0


@pytest.mark.parametrize("scanner", [FailingScanner()])
def test_failed_scan_reports_generic_error(client: TestClient) -> None:
    start = start_scan(client)
    assert start.status_code == 202

    response = client.get(f"/api/v1/scans/{start.json()['scan_id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "failed"
    assert body["failed_at"] is not None
    assert body["completed_at"] is None
    assert body["error"] == "scanner execution failed"
    assert SECRET_VALUE not in response.text
    assert REPOSITORY_PATH not in response.text


def test_responses_never_expose_sensitive_information(client: TestClient) -> None:
    start = start_scan(client)
    status = client.get(f"/api/v1/scans/{start.json()['scan_id']}")

    for response in (start, status):
        text = response.text
        assert REPOSITORY_PATH not in text
        assert "repository_path" not in text
        assert "config.py" not in text
        assert "aws-access-key" not in text


def test_start_scan_for_unknown_target_returns_404(
    client: TestClient, scanner: FakeScanner
) -> None:
    response = start_scan(client, target_id="not-registered")

    assert response.status_code == 404
    assert response.json() == {"detail": "Target not found"}
    assert scanner.calls == []


def test_start_scan_with_unknown_scanner_returns_422(
    client: TestClient, scanner: FakeScanner
) -> None:
    response = start_scan(client, scanners=["git", "trufflehog"])

    assert response.status_code == 422
    assert response.json() == {"detail": "unknown scanner(s): trufflehog"}
    assert scanner.calls == []


def test_get_unknown_scan_returns_404(client: TestClient) -> None:
    response = client.get("/api/v1/scans/00000000-0000-0000-0000-000000000000")

    assert response.status_code == 404
    assert response.json() == {"detail": "Scan not found"}


def test_get_scan_invalid_id_returns_422(client: TestClient) -> None:
    response = client.get("/api/v1/scans/not-a-uuid")

    assert response.status_code == 422


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"target_id": ""},
        {"target_id": "   "},
        {"target_id": "x" * 129},
        {"target_id": "org/repo"},
        {"target_id": "org\nrepo"},
        {"target_id": 123},
        {"target_id": TARGET_ID, "repository_path": REPOSITORY_PATH},
        {"target_id": TARGET_ID, "scanners": []},
        {"target_id": TARGET_ID, "scanners": "git"},
        {"target_id": TARGET_ID, "scanners": ["bad name"]},
        {"target_id": TARGET_ID, "options": {"unknown": True}},
        {"target_id": TARGET_ID, "exposure": "nope"},
        {"target_id": TARGET_ID, "unknown": 1},
    ],
)
def test_start_scan_rejects_invalid_input(
    client: TestClient, scanner: FakeScanner, body: dict
) -> None:
    response = client.post("/api/v1/scans", json=body)

    assert response.status_code == 422
    assert scanner.calls == []


def test_start_scan_accepts_risk_context(client: TestClient) -> None:
    response = start_scan(client, exposure="public", high_impact_resource=True)

    assert response.status_code == 202


def test_start_scan_normalizes_input(client: TestClient, scanner: FakeScanner) -> None:
    response = start_scan(client, target_id=f"  {TARGET_ID}  ", scanners=[" GIT "])

    assert response.status_code == 202
    assert response.json()["target_id"] == TARGET_ID
    assert scanner.calls[0].target_id == TARGET_ID


def test_each_scan_gets_unique_id(client: TestClient) -> None:
    first = start_scan(client).json()["scan_id"]
    second = start_scan(client).json()["scan_id"]

    assert first != second
    assert client.get(f"/api/v1/scans/{first}").status_code == 200
    assert client.get(f"/api/v1/scans/{second}").status_code == 200


HISTORY_START = datetime(2026, 11, 30, 10, 0, tzinfo=UTC)


def seed_scan(
    store: InMemoryScanStore,
    target_id: str = TARGET_ID,
    status: ScanExecutionStatus = ScanExecutionStatus.COMPLETED,
    minutes: int = 0,
) -> str:
    job = ScanJob(
        target_id=target_id,
        status=status,
        created_at=HISTORY_START + timedelta(minutes=minutes),
    )
    store.save(ScanRecord(job=job, execution=ScanExecution(scan_id=job.id, status=status)))
    return str(job.id)


def test_list_scans_empty(client: TestClient) -> None:
    response = client.get("/api/v1/scans")

    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}


def test_list_scans_includes_started_scans(client: TestClient) -> None:
    scan_id = start_scan(client).json()["scan_id"]

    body = client.get("/api/v1/scans").json()

    assert body["total"] == 1
    [item] = body["items"]
    assert item == client.get(f"/api/v1/scans/{scan_id}").json()
    assert item["status"] == "completed"
    assert item["finding_count"] == 2
    assert item["created_at"] is not None


def test_list_scans_newest_first(client: TestClient, scan_store: InMemoryScanStore) -> None:
    old = seed_scan(scan_store, minutes=0)
    new = seed_scan(scan_store, minutes=5)
    middle = seed_scan(scan_store, minutes=2)

    body = client.get("/api/v1/scans").json()

    assert [item["scan_id"] for item in body["items"]] == [new, middle, old]


def test_list_scans_filters(client: TestClient, scan_store: InMemoryScanStore) -> None:
    match = seed_scan(scan_store, "repo-1", ScanExecutionStatus.FAILED)
    seed_scan(scan_store, "repo-1", ScanExecutionStatus.COMPLETED)
    seed_scan(scan_store, "repo-2", ScanExecutionStatus.FAILED)

    both = client.get("/api/v1/scans", params={"target_id": "repo-1", "status": "failed"}).json()
    by_target = client.get("/api/v1/scans", params={"target_id": "repo-2"}).json()
    by_status = client.get("/api/v1/scans", params={"status": "completed"}).json()

    assert [item["scan_id"] for item in both["items"]] == [match]
    assert both["total"] == 1
    assert by_target["total"] == 1
    assert by_target["items"][0]["target_id"] == "repo-2"
    assert by_status["total"] == 1
    assert by_status["items"][0]["status"] == "completed"


def test_list_scans_paginates(client: TestClient, scan_store: InMemoryScanStore) -> None:
    seeded = [seed_scan(scan_store, minutes=minute) for minute in range(5)]
    newest_first = list(reversed(seeded))

    first = client.get("/api/v1/scans", params={"limit": 2}).json()
    second = client.get("/api/v1/scans", params={"limit": 2, "offset": 2}).json()
    beyond = client.get("/api/v1/scans", params={"limit": 2, "offset": 10}).json()

    assert [item["scan_id"] for item in first["items"]] == newest_first[:2]
    assert [item["scan_id"] for item in second["items"]] == newest_first[2:4]
    assert (second["total"], second["limit"], second["offset"]) == (5, 2, 2)
    assert beyond["items"] == []
    assert beyond["total"] == 5


def test_list_scans_never_exposes_sensitive_information(client: TestClient) -> None:
    start_scan(client)

    text = client.get("/api/v1/scans").text

    assert REPOSITORY_PATH not in text
    assert "repository_path" not in text
    assert "config.py" not in text


@pytest.mark.parametrize(
    "params",
    [
        {"status": "done"},
        {"target_id": ""},
        {"target_id": "x" * 129},
        {"limit": 0},
        {"limit": 201},
        {"limit": "ten"},
        {"offset": -1},
    ],
)
def test_list_scans_rejects_invalid_query(client: TestClient, params: dict) -> None:
    response = client.get("/api/v1/scans", params=params)

    assert response.status_code == 422
