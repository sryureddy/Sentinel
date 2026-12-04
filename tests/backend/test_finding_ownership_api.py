"""Finding owner, notes and allowed_transitions API tests (service overridden, no database)."""

from datetime import UTC, datetime
from uuid import uuid4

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
from backend.app.models.finding import (
    OWNER_MAX_LENGTH,
    Finding,
    FindingSource,
    FindingStatus,
    Severity,
)
from backend.app.models.finding_event import (
    NOTE_MAX_LENGTH,
    SYSTEM_ACTOR,
    FindingEvent,
    FindingEventType,
)
from tests.auth_helpers import ADMIN_EMAIL

pytestmark = pytest.mark.usefixtures("admin_user")


def make_finding(
    status: FindingStatus = FindingStatus.DISCOVERED, owner: str | None = None
) -> Finding:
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
        owner=owner,
        created_at=now,
        updated_at=now,
    )


class FakeService:
    def __init__(self, findings=None, error: Exception | None = None) -> None:
        self.findings = {finding.id: finding for finding in findings or []}
        self.error = error
        self.owner_calls: list[str | None] = []
        self.note_calls: list[str] = []
        self.list_filters: list[FindingFilters] = []

    def _get(self, finding_id) -> Finding:
        if self.error:
            raise self.error
        finding = self.findings.get(finding_id)
        if finding is None:
            raise FindingNotFoundError(str(finding_id))
        return finding

    def get_finding(self, finding_id):
        return self._get(finding_id)

    def list_findings(self, filters=None, *, limit=50, offset=0):
        self.list_filters.append(filters)
        items = list(self.findings.values())
        return FindingPage(items=items, total=len(items), limit=limit, offset=offset)

    def change_owner(self, finding_id, owner, *, actor=SYSTEM_ACTOR):
        finding = self._get(finding_id)
        self.owner_calls.append(owner)
        finding.owner = owner
        return finding

    def add_note(self, finding_id, note, *, actor=SYSTEM_ACTOR):
        self._get(finding_id)
        self.note_calls.append(note)
        return FindingEvent(
            id=uuid4(),
            finding_id=finding_id,
            event_type=FindingEventType.NOTE_ADDED,
            actor=actor,
            comment=note,
            created_at=datetime.now(UTC),
        )


@pytest.fixture
def use_service():
    def install(service: FakeService) -> TestClient:
        app.dependency_overrides[get_finding_service] = lambda: service
        return TestClient(app)

    yield install
    app.dependency_overrides.pop(get_finding_service, None)


def owner_url(finding_id) -> str:
    return f"/api/v1/findings/{finding_id}/owner"


def notes_url(finding_id) -> str:
    return f"/api/v1/findings/{finding_id}/notes"


# Owner


def test_set_owner_returns_updated_finding(use_service) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(owner_url(finding.id), json={"owner": "  platform-team  "})

    assert response.status_code == 200
    assert response.json()["owner"] == "platform-team"
    assert service.owner_calls == ["platform-team"]


@pytest.mark.parametrize("value", [None, "", "   "])
def test_null_or_blank_owner_clears_it(use_service, value) -> None:
    finding = make_finding(owner="platform-team")
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(owner_url(finding.id), json={"owner": value})

    assert response.status_code == 200
    assert response.json()["owner"] is None
    assert service.owner_calls == [None]


def test_owner_at_max_length_is_accepted(use_service) -> None:
    finding = make_finding()
    client = use_service(FakeService([finding]))

    response = client.patch(owner_url(finding.id), json={"owner": "x" * OWNER_MAX_LENGTH})

    assert response.status_code == 200


@pytest.mark.parametrize(
    "body",
    [{}, {"owner": "x" * (OWNER_MAX_LENGTH + 1)}, {"owner": 42}, {"owner": "a", "actor": "b"}],
    ids=["missing", "too-long", "not-a-string", "unknown-field"],
)
def test_invalid_owner_body_returns_422(use_service, body) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.patch(owner_url(finding.id), json=body)

    assert response.status_code == 422
    assert service.owner_calls == []


def test_owner_missing_finding_returns_404(use_service) -> None:
    client = use_service(FakeService())

    response = client.patch(owner_url(uuid4()), json={"owner": "platform-team"})

    assert response.status_code == 404
    assert response.json() == {"detail": "Finding not found"}


# Notes


def test_add_note_returns_201_with_event(use_service) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.post(
        notes_url(finding.id), json={"note": "  Rotation scheduled with the payments team "}
    )

    assert response.status_code == 201
    body = response.json()
    assert body["type"] == "note_added"
    assert body["finding_id"] == str(finding.id)
    assert body["comment"] == "Rotation scheduled with the payments team"
    assert body["actor"] == ADMIN_EMAIL
    assert body["from_status"] is None and body["to_owner"] is None
    assert service.note_calls == ["Rotation scheduled with the payments team"]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"note": ""},
        {"note": "   "},
        {"note": None},
        {"note": "x" * (NOTE_MAX_LENGTH + 1)},
        {"note": "ok", "comment": "extra"},
    ],
    ids=["missing", "empty", "blank", "null", "too-long", "unknown-field"],
)
def test_invalid_note_body_returns_422(use_service, body) -> None:
    finding = make_finding()
    service = FakeService([finding])
    client = use_service(service)

    response = client.post(notes_url(finding.id), json=body)

    assert response.status_code == 422
    assert service.note_calls == []


def test_note_missing_finding_returns_404(use_service) -> None:
    client = use_service(FakeService())

    response = client.post(notes_url(uuid4()), json={"note": "Rotation scheduled"})

    assert response.status_code == 404


@pytest.mark.parametrize("action", ["owner", "note"])
def test_service_error_returns_503(use_service, action) -> None:
    client = use_service(FakeService(error=FindingServiceError("findings are unavailable")))

    if action == "owner":
        response = client.patch(owner_url(uuid4()), json={"owner": "platform-team"})
    else:
        response = client.post(notes_url(uuid4()), json={"note": "Rotation scheduled"})

    assert response.status_code == 503
    assert response.json() == {"detail": "Findings are temporarily unavailable"}


def test_invalid_finding_id_returns_422(use_service) -> None:
    client = use_service(FakeService())

    assert client.patch(owner_url("nope"), json={"owner": "a"}).status_code == 422
    assert client.post(notes_url("nope"), json={"note": "a"}).status_code == 422


# Owner filter and finding response


def test_list_passes_owner_filter(use_service) -> None:
    service = FakeService()
    client = use_service(service)

    response = client.get("/api/v1/findings?owner=platform-team")

    assert response.status_code == 200
    assert service.list_filters[0].owner == "platform-team"


def test_owner_filter_too_long_returns_422(use_service) -> None:
    client = use_service(FakeService())

    response = client.get(f"/api/v1/findings?owner={'x' * (OWNER_MAX_LENGTH + 1)}")

    assert response.status_code == 422


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (FindingStatus.DISCOVERED, ["confirmed", "false_positive", "remediated"]),
        (FindingStatus.CONFIRMED, ["false_positive", "remediated"]),
        (FindingStatus.FALSE_POSITIVE, ["confirmed"]),
        (FindingStatus.REMEDIATED, []),
    ],
)
def test_finding_response_includes_allowed_transitions(use_service, status, expected) -> None:
    finding = make_finding(status=status, owner="platform-team")
    client = use_service(FakeService([finding]))

    detail = client.get(f"/api/v1/findings/{finding.id}").json()
    item = client.get("/api/v1/findings").json()["items"][0]

    assert detail["allowed_transitions"] == expected
    assert item["allowed_transitions"] == expected
    assert detail["owner"] == "platform-team"
