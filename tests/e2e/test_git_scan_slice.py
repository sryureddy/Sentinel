"""End-to-end tests for the Git scanning vertical slice.

POST /targets -> POST /scans -> ScanOrchestrator -> Scanner -> normalization -> risk scoring
-> FindingPersistenceService -> database -> GET /scans/{id} -> GET /findings

The database is an in-memory SQLite engine shared by the scan recorder and the findings
API, so no PostgreSQL instance is needed. Most tests use a fake scanner; one runs the
real GitScanner and gitleaks against a throwaway repository and is skipped when gitleaks
is not installed.
"""

from __future__ import annotations

import logging
import shutil
import subprocess
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.api.v1.scans import get_finding_recorder, get_scan_store, get_scanner_registry
from backend.app.api.v1.targets import get_target_store
from backend.app.auth.roles import Role
from backend.app.config import settings
from backend.app.database import get_db
from backend.app.findings.persistence import SessionFindingRecorder
from backend.app.main import app
from backend.app.models.base import Base
from backend.app.models.finding import Finding
from backend.app.models.finding_event import FindingEvent
from backend.app.models.secret import Secret
from backend.app.scanners.models import RawSecretType, ScanInput, ScannerMetadata, ScanResult
from backend.app.scans.configuration import ScannerRegistry, default_scanner_registry
from backend.app.scans.store import InMemoryScanStore
from backend.app.targets.store import InMemoryTargetStore
from tests.auth_helpers import bearer, create_user

# A fake AWS access key with enough entropy for gitleaks' aws-access-token rule to fire.
# Assembled at runtime so secret scanners don't flag this source file.
SECRET_VALUE = "AKIA" + "Z3MSJV4WWNKWW5FD"
TARGET_ID = "payments-service"


class FakeGitScanner:
    """Stands in for gitleaks; reports where it 'found' a secret, never the value."""

    def scan(self, scan_input: ScanInput) -> list[ScanResult]:
        return [
            ScanResult(
                secret_type=RawSecretType.AWS_KEY,
                source=scan_input.target_id,
                location="config/settings.py:12",
                confidence=1.0,
                metadata=ScannerMetadata(scanner_name="gitleaks", detection_method="aws-key"),
            ),
            ScanResult(
                secret_type=RawSecretType.GITHUB_TOKEN,
                source=scan_input.target_id,
                location=".env:3",
                confidence=0.8,
                metadata=ScannerMetadata(scanner_name="gitleaks", detection_method="github-pat"),
            ),
        ]


@pytest.fixture
def session_factory() -> Iterator[sessionmaker[Session]]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    try:
        yield sessionmaker(bind=engine, autoflush=False)
    finally:
        engine.dispose()


@pytest.fixture
def registry() -> ScannerRegistry:
    return ScannerRegistry({"git": FakeGitScanner})


@pytest.fixture
def client(session_factory, registry, monkeypatch) -> Iterator[TestClient]:
    monkeypatch.setattr(
        settings,
        "scan_allowed_base_dirs",
        f"/srv/repos,{tempfile.gettempdir()}",
    )
    scans, targets = InMemoryScanStore(), InMemoryTargetStore()

    def override_get_db() -> Iterator[Session]:
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_scan_store] = lambda: scans
    app.dependency_overrides[get_target_store] = lambda: targets
    app.dependency_overrides[get_scanner_registry] = lambda: registry
    app.dependency_overrides[get_finding_recorder] = lambda: SessionFindingRecorder(session_factory)
    with session_factory() as db:
        admin = create_user(db, Role.ADMIN)
    try:
        client = TestClient(app)
        client.headers.update(bearer(client, admin.email))
        yield client
    finally:
        app.dependency_overrides.clear()


def register_target(client: TestClient, url: str) -> None:
    response = client.post(
        "/api/v1/targets",
        json={"id": TARGET_ID, "provider": "generic_git", "url": url},
    )
    assert response.status_code == 201, response.text


def run_scan(client: TestClient, **body: object) -> dict:
    start = client.post("/api/v1/scans", json={"target_id": TARGET_ID, **body})
    assert start.status_code == 202, start.text
    # TestClient runs background tasks before returning, so the scan has finished here.
    status = client.get(f"/api/v1/scans/{start.json()['scan_id']}")
    assert status.status_code == 200
    return status.json()


def stored_text(session_factory: sessionmaker[Session]) -> str:
    """Every value stored in the findings and secrets tables, as one string."""
    with session_factory() as db:
        rows = [*db.scalars(select(Finding)), *db.scalars(select(Secret))]
        return " ".join(
            str(getattr(row, column.key)) for row in rows for column in inspect(row).mapper.columns
        )


def test_scan_results_are_persisted_and_available_through_the_api(
    client: TestClient,
    tmp_path: Path,
) -> None:
    register_target(client, str(tmp_path))

    status = run_scan(client, exposure="public", high_impact_resource=True)

    assert status["status"] == "completed"
    assert status["finding_count"] == 2
    assert status["error"] is None

    findings = client.get("/api/v1/findings", params={"repository": TARGET_ID}).json()
    assert findings["total"] == 2
    by_path = {item["file_path"]: item for item in findings["items"]}
    assert set(by_path) == {"config/settings.py", ".env"}

    aws = by_path["config/settings.py"]
    assert aws["line_number"] == 12
    assert aws["source"] == "git"
    assert aws["repository"] == TARGET_ID
    assert aws["status"] == "discovered"
    assert aws["confidence"] == 1.0
    assert aws["risk_score"] is not None and aws["risk_score"] > 0
    assert aws["severity"] in {"high", "critical"}
    assert by_path[".env"]["risk_score"] < aws["risk_score"]

    detail = client.get(f"/api/v1/findings/{aws['id']}")
    assert detail.status_code == 200
    assert detail.json() == aws


def test_rescanning_updates_findings_instead_of_duplicating(client: TestClient) -> None:
    register_target(client, "/srv/repos/payments")

    run_scan(client)
    first = client.get("/api/v1/findings", params={"repository": TARGET_ID}).json()
    run_scan(client, exposure="public")
    second = client.get("/api/v1/findings", params={"repository": TARGET_ID}).json()

    assert second["total"] == first["total"] == 2
    assert {i["id"] for i in second["items"]} == {i["id"] for i in first["items"]}
    first_scores = {i["id"]: i["risk_score"] for i in first["items"]}
    assert all(i["risk_score"] > first_scores[i["id"]] for i in second["items"])


def test_failed_persistence_marks_scan_failed(
    client: TestClient,
    session_factory: sessionmaker[Session],
) -> None:
    register_target(client, "/srv/repos/payments")
    with session_factory() as db:
        # Drop only what finding persistence writes; the users table must stay for auth.
        tables = [FindingEvent.__table__, Finding.__table__, Secret.__table__]
        Base.metadata.drop_all(db.get_bind(), tables=tables)

    status = run_scan(client)

    assert status["status"] == "failed"
    assert status["error"] == "finding persistence failed"
    assert status["finding_count"] == 0


def test_unknown_scanner_is_rejected_before_scanning(
    client: TestClient,
    session_factory: sessionmaker[Session],
) -> None:
    register_target(client, "/srv/repos/payments")

    response = client.post("/api/v1/scans", json={"target_id": TARGET_ID, "scanners": ["nope"]})

    assert response.status_code == 422
    assert stored_text(session_factory) == ""


# --- Real gitleaks ---------------------------------------------------------------------


def git(repo: Path, *args: str) -> None:
    subprocess.run(
        ["git", "-c", "user.name=Sentinel Test", "-c", "user.email=test@sentinel.local", *args],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
    )


@pytest.fixture
def leaky_repository(tmp_path: Path) -> Path:
    repo = tmp_path / "payments-service"
    repo.mkdir()
    git(repo, "init")
    (repo / ".env").write_text(f"AWS_ACCESS_KEY_ID={SECRET_VALUE}\n")
    git(repo, "add", ".")
    git(repo, "commit", "-m", "add config")
    return repo


@pytest.mark.skipif(shutil.which("gitleaks") is None, reason="gitleaks is not installed")
@pytest.mark.parametrize("registry", [default_scanner_registry()])
def test_real_git_scan_never_exposes_secret_material(
    client: TestClient,
    session_factory: sessionmaker[Session],
    leaky_repository: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    register_target(client, str(leaky_repository))

    start = client.post(
        "/api/v1/scans",
        json={"target_id": TARGET_ID, "options": {"scan_history": True}},
    )
    status = client.get(f"/api/v1/scans/{start.json()['scan_id']}")
    findings = client.get("/api/v1/findings", params={"repository": TARGET_ID})

    assert status.json()["status"] == "completed", status.json()
    assert status.json()["finding_count"] >= 1

    items = findings.json()["items"]
    assert items, "gitleaks should detect the committed AWS key"
    env_finding = next(item for item in items if item["file_path"] == ".env")
    assert env_finding["line_number"] == 1
    assert env_finding["risk_score"] > 0
    assert env_finding["severity"] in {"low", "medium", "high", "critical"}

    for response in (start, status, findings):
        assert SECRET_VALUE not in response.text
        assert str(leaky_repository) not in response.text
    assert SECRET_VALUE not in stored_text(session_factory)
    assert SECRET_VALUE not in caplog.text
