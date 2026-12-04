"""Finding status and events API tests with the service overridden (no database needed)."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from backend.app.api.v1.findings import get_finding_service
from backend.app.findings.lifecycle import FindingLifecycle
from backend.app.findings.service import FindingNotFoundError, FindingServiceError
from backend.app.main import app
from backend.app.models.finding import Finding, FindingSource, FindingStatus, Severity
from backend.app.models.finding_event import (
    COMMENT_MAX_LENGTH,
    SYSTEM_ACTOR,
    FindingEvent,
    FindingEventType,
)
from tests.auth_helpers import ADMIN_EMAIL

pytestmark = pytest.mark.usefixtures("admin_user")


def make_finding(status: FindingStatus = FindingStatus.DISCOVERED) -> Finding:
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
        status=status,
        created_at=now,
        updated_at=now,
    )


class FakeService:
    """Applies the real lifecycle rules to in-memory findings."""

    def __init__(self, findings=None, error: Exception | None = None) -> None:
        self.findings = {finding.id: finding for finding in findings or []}
        self.events: list[FindingEvent] = []
        self.error = error
        self.calls: list[tuple[UUID, FindingStatus, str | None]] = []

    def change_status(self, finding_id, new_status, *, comment=None, actor=SYSTEM_ACTOR):
        if self.error:
            raise self.error
        self.calls.append((finding_id, new_status, comment))
        finding = self.findings.get(finding_id)
        if finding is None:
            raise FindingNotFoundError(str(finding_id))
        transition = FindingLifecycle().transition(finding.status, new_status)
        finding.status = transition.new_status
        self.events.append(
            FindingEvent(
                id=uuid4(),
                finding_id=finding_id,
                event_type=FindingEventType.STATUS_CHANGED,
                from_status=transition.previous_status,
                to_status=transition.new_status,
                actor=actor,
                comment=comment,
                created_at=datetime.now(UTC),
            )
        )
        return finding

    def list_events(self, finding_id):
        if self.error:
            raise self.error
        if finding_id not in self.findings:
            raise FindingNotFoundError(str(finding_id))
        events = [event for event in self.events if event.finding_id == finding_id]
        return list(reversed(events))  # newest first, like the real service


@pytest.fixture
def use_service():
    def install(service: FakeService) -> TestClient:
        app.dependency_overrides[get_finding_service] = lambda: service
        return TestClient(app)

    yield install
    app.dependency_overrides.pop(get_finding_service, None)


def status_url(finding_id) -> str:
    return f"/api/v1/findings/{finding_id}/status"


def events_url(finding_id) -> str:
    return f"/api/v1/findings/{finding_id}/events"


def test_patch_status_returns_updated_finding(use_service) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(
        status_url(finding.id), json={"status": "remediated", "comment": "Key rotated and revoked"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(finding.id)
    assert body["status"] == "remediated"
    assert body["allowed_transitions"] == []
    assert "fingerprint" not in body
    assert service.calls == [(finding.id, FindingStatus.REMEDIATED, "Key rotated and revoked")]


def test_comment_is_optional(use_service) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(status_url(finding.id), json={"status": "confirmed"})

    assert response.status_code == 200
    assert service.calls[0][2] is None


def test_blank_comment_is_stored_as_none(use_service) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    client.patch(status_url(finding.id), json={"status": "confirmed", "comment": "   "})

    assert service.calls[0][2] is None


def test_invalid_transition_returns_409(use_service) -> None:
    finding = make_finding(FindingStatus.REMEDIATED)
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(status_url(finding.id), json={"status": "confirmed"})

    assert response.status_code == 409
    assert response.json() == {"detail": "Invalid status transition: remediated -> confirmed"}
    assert finding.status == FindingStatus.REMEDIATED
    assert service.events == []


def test_same_status_returns_409(use_service) -> None:
    finding = make_finding(FindingStatus.CONFIRMED)
    client = use_service(FakeService([finding]))

    response = client.patch(status_url(finding.id), json={"status": "confirmed"})

    assert response.status_code == 409


def test_patch_missing_finding_returns_404(use_service) -> None:
    client = use_service(FakeService())

    response = client.patch(status_url(uuid4()), json={"status": "confirmed"})

    assert response.status_code == 404
    assert response.json() == {"detail": "Finding not found"}


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"status": "resolved"},
        {"status": "confirmed", "comment": "x" * (COMMENT_MAX_LENGTH + 1)},
        {"status": "confirmed", "actor": "someone-else"},
    ],
    ids=["missing-status", "unknown-status", "comment-too-long", "unknown-field"],
)
def test_invalid_body_returns_422(use_service, body) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(status_url(finding.id), json=body)

    assert response.status_code == 422
    assert service.calls == []


def test_invalid_finding_id_returns_422(use_service) -> None:
    client = use_service(FakeService())

    assert client.patch(status_url("not-a-uuid"), json={"status": "confirmed"}).status_code == 422
    assert client.get(events_url("not-a-uuid")).status_code == 422


def test_events_follow_status_changes(use_service) -> None:
    finding = make_finding()
    client = use_service(FakeService([finding]))

    client.patch(status_url(finding.id), json={"status": "confirmed", "comment": "Verified"})
    client.patch(status_url(finding.id), json={"status": "remediated"})
    response = client.get(events_url(finding.id))

    assert response.status_code == 200
    items = response.json()["items"]
    assert [(i["from_status"], i["to_status"]) for i in items] == [
        ("confirmed", "remediated"),
        ("discovered", "confirmed"),
    ]
    assert set(items[0]) == {
        "id",
        "finding_id",
        "type",
        "actor",
        "comment",
        "from_status",
        "to_status",
        "from_owner",
        "to_owner",
        "created_at",
    }
    assert items[1]["type"] == "status_changed"
    assert items[1]["finding_id"] == str(finding.id)
    assert items[1]["actor"] == ADMIN_EMAIL
    assert items[1]["comment"] == "Verified"
    assert items[0]["comment"] is None


def test_events_empty_for_unchanged_finding(use_service) -> None:
    finding = make_finding()
    client = use_service(FakeService([finding]))

    response = client.get(events_url(finding.id))

    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_events_missing_finding_returns_404(use_service) -> None:
    client = use_service(FakeService())

    response = client.get(events_url(uuid4()))

    assert response.status_code == 404
    assert response.json() == {"detail": "Finding not found"}


@pytest.mark.parametrize("method", ["patch", "get"])
def test_service_error_returns_503_without_details(use_service, method: str) -> None:
    client = use_service(FakeService(error=FindingServiceError("findings are unavailable")))
    finding_id = uuid4()

    if method == "patch":
        response = client.patch(status_url(finding_id), json={"status": "confirmed"})
    else:
        response = client.get(events_url(finding_id))

    assert response.status_code == 503
    assert response.json() == {"detail": "Findings are temporarily unavailable"}
