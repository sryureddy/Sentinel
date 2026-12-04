"""The scan API with its real PostgreSQL wiring: scans outlive the process that ran them."""

from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.app.api.v1.scans import get_scan_store, get_scanner_registry
from backend.app.config import settings
from backend.app.main import app, recover_interrupted_scans
from backend.app.models.base import Base
from backend.app.models.finding import Finding
from backend.app.scanners.models import RawSecretType, ScanInput, ScannerMetadata, ScanResult
from backend.app.scans.configuration import ScannerRegistry
from backend.app.scans.models import ScanExecution, ScanExecutionStatus, ScanJob
from backend.app.scans.postgres_store import INTERRUPTED_ERROR, PostgresScanStore
from backend.app.scans.store import ScanRecord, ScanStoreError

pytestmark = pytest.mark.usefixtures("admin_user")

TARGET_ID = "payments"


class FakeGitScanner:
    def scan(self, scan_input: ScanInput) -> list[ScanResult]:
        return [
            ScanResult(
                secret_type=RawSecretType.AWS_KEY,
                source=scan_input.target_id,
                location="config/settings.py:12",
                confidence=1.0,
                metadata=ScannerMetadata(scanner_name="gitleaks", detection_method="aws-key"),
            )
        ]


@pytest.fixture
def engine() -> Iterator[object]:
    engine = create_engine(settings.database_url)
    Base.metadata.create_all(engine)
    try:
        yield engine
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def client(engine, monkeypatch) -> Iterator[TestClient]:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(settings, "scan_allowed_base_dirs", "/srv/repos")
    registry = ScannerRegistry({"git": FakeGitScanner})
    app.dependency_overrides[get_scanner_registry] = lambda: registry
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def register_target(client: TestClient) -> None:
    response = client.post(
        "/api/v1/targets",
        json={"id": TARGET_ID, "provider": "generic_git", "url": "/srv/repos/payments"},
    )
    assert response.status_code == 201, response.text


def test_scan_survives_a_restart(client: TestClient, engine) -> None:  # type: ignore[no-untyped-def]
    register_target(client)
    started = client.post("/api/v1/scans", json={"target_id": TARGET_ID})
    assert started.status_code == 202, started.text
    scan_id = started.json()["scan_id"]

    # A fresh client stands in for a restarted process: nothing is held in memory.
    with TestClient(app) as restarted:
        status = restarted.get(f"/api/v1/scans/{scan_id}")
        history = restarted.get("/api/v1/scans", params={"target_id": TARGET_ID})

    assert status.status_code == 200
    assert status.json()["status"] == "completed"
    assert status.json()["finding_count"] == 1
    assert [item["scan_id"] for item in history.json()["items"]] == [scan_id]

    with Session(engine) as db:
        assert [str(value) for value in db.scalars(select(Finding.last_scan_id))] == [scan_id]


def test_startup_fails_scans_left_running(engine) -> None:  # type: ignore[no-untyped-def]
    with TestClient(app) as setup:
        register_target(setup)
    job = ScanJob(
        target_id=TARGET_ID,
        status=ScanExecutionStatus.RUNNING,
        created_at=datetime.now(UTC),
    )
    PostgresScanStore(lambda: Session(engine)).save(
        ScanRecord(
            job=job,
            execution=ScanExecution(
                scan_id=job.id,
                status=ScanExecutionStatus.RUNNING,
                started_at=job.created_at,
            ),
        )
    )

    recover_interrupted_scans()

    status = TestClient(app).get(f"/api/v1/scans/{job.id}").json()
    assert status["status"] == "failed"
    assert status["error"] == INTERRUPTED_ERROR
    assert status["failed_at"] is not None


def test_storage_failure_returns_503() -> None:
    class BrokenStore:
        def get(self, scan_id):  # type: ignore[no-untyped-def]
            raise ScanStoreError("failed to read scans")

        def list(self, **_):  # type: ignore[no-untyped-def]
            raise ScanStoreError("failed to read scans")

    app.dependency_overrides[get_scan_store] = BrokenStore
    try:
        client = TestClient(app)
        responses = [
            client.get("/api/v1/scans/00000000-0000-0000-0000-000000000000"),
            client.get("/api/v1/scans"),
        ]
    finally:
        app.dependency_overrides.clear()

    for response in responses:
        assert response.status_code == 503
        assert response.json()["detail"] == "Scan storage is unavailable"
