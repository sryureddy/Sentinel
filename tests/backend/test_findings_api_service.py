"""Findings API tests with the service dependency overridden (no database needed)."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app.api.v1.findings import get_finding_service
from backend.app.findings.service import (
    FindingFilters,
    FindingNotFoundError,
    FindingPage,
    FindingServiceError,
)
from backend.app.main import app
from backend.app.models.finding import Finding, FindingSource, FindingStatus, Severity

pytestmark = pytest.mark.usefixtures("admin_user")


def make_finding() -> Finding:
    now = datetime.now(UTC)
    return Finding(
        id=uuid4(),
        secret_id=uuid4(),
        source=FindingSource.GIT,
        repository="org/repo",
        file_path="config.py",
        line_number=3,
        confidence=0.9,
        risk_score=72.5,
        severity=Severity.HIGH,
        status=FindingStatus.DISCOVERED,
        created_at=now,
        updated_at=now,
    )


class FakeService:
    def __init__(self, findings=None, error: Exception | None = None) -> None:
        self.findings = findings or []
        self.error = error
        self.list_calls: list[tuple[FindingFilters, int, int]] = []

    def list_findings(self, filters=None, *, limit=50, offset=0) -> FindingPage:
        if self.error:
            raise self.error
        self.list_calls.append((filters, limit, offset))
        return FindingPage(
            items=self.findings, total=len(self.findings), limit=limit, offset=offset
        )

    def get_finding(self, finding_id: UUID) -> Finding:
        if self.error:
            raise self.error
        for finding in self.findings:
            if finding.id == finding_id:
                return finding
        raise FindingNotFoundError(str(finding_id))


@pytest.fixture
def use_service():
    def install(service: FakeService) -> TestClient:
        app.dependency_overrides[get_finding_service] = lambda: service
        return TestClient(app)

    yield install
    app.dependency_overrides.pop(get_finding_service, None)


def test_list_passes_filters_and_pagination_to_service(use_service) -> None:
    service = FakeService()
    client = use_service(service)

    response = client.get(
        "/api/v1/findings?severity=high&status=confirmed&source=git&repository=org/r"
        "&limit=10&offset=5"
    )

    assert response.status_code == 200
    filters, limit, offset = service.list_calls[0]
    assert filters == FindingFilters(
        severity=Severity.HIGH,
        status=FindingStatus.CONFIRMED,
        source=FindingSource.GIT,
        repository="org/r",
    )
    assert (limit, offset) == (10, 5)


def test_response_includes_risk_score_and_severity(use_service) -> None:
    finding = make_finding()
    client = use_service(FakeService([finding]))

    item = client.get("/api/v1/findings").json()["items"][0]

    assert item["risk_score"] == 72.5
    assert item["severity"] == "high"
    assert client.get(f"/api/v1/findings/{finding.id}").json()["risk_score"] == 72.5


def test_response_fields_are_explicit(use_service) -> None:
    client = use_service(FakeService([make_finding()]))

    item = client.get("/api/v1/findings").json()["items"][0]

    assert set(item) == {
        "id",
        "secret_id",
        "source",
        "repository",
        "file_path",
        "line_number",
        "confidence",
        "risk_score",
        "severity",
        "status",
        "owner",
        "allowed_transitions",
        "created_at",
        "updated_at",
    }


def test_get_not_found(use_service) -> None:
    client = use_service(FakeService())

    response = client.get(f"/api/v1/findings/{uuid4()}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Finding not found"}


@pytest.mark.parametrize("path", ["/api/v1/findings", f"/api/v1/findings/{uuid4()}"])
def test_service_error_returns_503_without_details(use_service, path: str) -> None:
    client = use_service(FakeService(error=FindingServiceError("findings are unavailable")))

    response = client.get(path)

    assert response.status_code == 503
    assert response.json() == {"detail": "Findings are temporarily unavailable"}
