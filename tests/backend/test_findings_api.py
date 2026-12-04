import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.main import app
from backend.app.models.base import Base
from backend.app.models.finding import Finding, FindingSource, FindingStatus, Severity
from backend.app.models.secret import Secret, SecretType
from tests.auth_helpers import ADMIN_EMAIL

pytestmark = pytest.mark.usefixtures("admin_user")

client = TestClient(app)


@pytest.fixture
def db_session():
    engine = create_engine(settings.database_url)
    Base.metadata.create_all(engine)
    session = Session(engine)
    try:
        yield session
    finally:
        session.rollback()
        Base.metadata.drop_all(engine)
        session.close()


def _make_finding(
    db_session,
    *,
    severity=Severity.HIGH,
    status=FindingStatus.DISCOVERED,
    source=FindingSource.GIT,
    repository="org/repo-a",
    confidence=0.9,
):
    secret = Secret(secret_type=SecretType.API_KEY, fingerprint=f"fp-{repository}-{severity}")
    db_session.add(secret)
    db_session.flush()

    finding = Finding(
        secret_id=secret.id,
        source=source,
        repository=repository,
        confidence=confidence,
        severity=severity,
        status=status,
    )
    db_session.add(finding)
    db_session.flush()
    db_session.commit()
    return finding


def test_list_findings_empty(db_session):
    response = client.get("/api/v1/findings")
    assert response.status_code == 200
    body = response.json()
    assert body == {"items": [], "total": 0, "limit": 50, "offset": 0}


def test_list_findings_returns_created(db_session):
    _make_finding(db_session)
    response = client.get("/api/v1/findings")
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert len(body["items"]) == 1


def test_get_finding_success(db_session):
    finding = _make_finding(db_session)
    response = client.get(f"/api/v1/findings/{finding.id}")
    assert response.status_code == 200
    assert response.json()["id"] == str(finding.id)


def test_get_finding_not_found(db_session):
    response = client.get("/api/v1/findings/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404


def test_get_finding_invalid_id(db_session):
    response = client.get("/api/v1/findings/not-a-uuid")
    assert response.status_code == 422


def test_pagination_limit(db_session):
    for i in range(3):
        _make_finding(db_session, repository=f"org/repo-{i}")
    response = client.get("/api/v1/findings?limit=2")
    body = response.json()
    assert len(body["items"]) == 2
    assert body["total"] == 3
    assert body["limit"] == 2


def test_pagination_offset(db_session):
    for i in range(3):
        _make_finding(db_session, repository=f"org/repo-{i}")
    response = client.get("/api/v1/findings?limit=2&offset=2")
    body = response.json()
    assert len(body["items"]) == 1
    assert body["offset"] == 2


def test_filter_by_severity(db_session):
    _make_finding(db_session, severity=Severity.HIGH)
    _make_finding(db_session, severity=Severity.LOW, repository="org/other")
    response = client.get("/api/v1/findings?severity=high")
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["severity"] == "high"


def test_filter_by_status(db_session):
    _make_finding(db_session, status=FindingStatus.DISCOVERED)
    _make_finding(db_session, status=FindingStatus.REMEDIATED, repository="org/other")
    response = client.get("/api/v1/findings?status=remediated")
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["status"] == "remediated"


def test_filter_by_source(db_session):
    _make_finding(db_session, source=FindingSource.GIT)
    _make_finding(db_session, source=FindingSource.KUBERNETES, repository="org/other")
    response = client.get("/api/v1/findings?source=kubernetes")
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["source"] == "kubernetes"


def test_filter_by_repository(db_session):
    _make_finding(db_session, repository="org/target-repo")
    _make_finding(db_session, repository="org/other-repo")
    response = client.get("/api/v1/findings?repository=org/target-repo")
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["repository"] == "org/target-repo"


def test_invalid_severity_value(db_session):
    response = client.get("/api/v1/findings?severity=not-a-real-severity")
    assert response.status_code == 422


def test_invalid_limit_too_high(db_session):
    response = client.get("/api/v1/findings?limit=99999")
    assert response.status_code == 422


def test_invalid_limit_negative(db_session):
    response = client.get("/api/v1/findings?limit=-1")
    assert response.status_code == 422


def test_response_does_not_expose_secret_material(db_session):
    _make_finding(db_session)
    response = client.get("/api/v1/findings")
    body_text = response.text.lower()
    assert "fingerprint" not in body_text
    assert "secret_type" not in body_text or "fp-" not in body_text


def test_health_endpoint_unchanged():
    response = client.get("/health")
    assert response.status_code == 200
    assert "status" in response.json()


def test_status_change_is_persisted_with_audit_event(db_session):
    finding = _make_finding(db_session)

    response = client.patch(
        f"/api/v1/findings/{finding.id}/status",
        json={"status": "remediated", "comment": "Key rotated and revoked"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "remediated"

    db_session.expire_all()
    assert db_session.get(Finding, finding.id).status == FindingStatus.REMEDIATED

    events = client.get(f"/api/v1/findings/{finding.id}/events").json()["items"]
    assert len(events) == 1
    assert events[0]["from_status"] == "discovered"
    assert events[0]["to_status"] == "remediated"
    assert events[0]["actor"] == ADMIN_EMAIL
    assert events[0]["comment"] == "Key rotated and revoked"


def test_invalid_status_change_returns_409_and_changes_nothing(db_session):
    finding = _make_finding(db_session, status=FindingStatus.REMEDIATED)

    response = client.patch(f"/api/v1/findings/{finding.id}/status", json={"status": "confirmed"})

    assert response.status_code == 409
    db_session.expire_all()
    assert db_session.get(Finding, finding.id).status == FindingStatus.REMEDIATED
    assert client.get(f"/api/v1/findings/{finding.id}/events").json() == {"items": []}


def test_every_status_change_creates_an_event(db_session):
    finding = _make_finding(db_session)

    for status in ("false_positive", "confirmed", "remediated"):
        assert (
            client.patch(
                f"/api/v1/findings/{finding.id}/status", json={"status": status}
            ).status_code
            == 200
        )

    events = client.get(f"/api/v1/findings/{finding.id}/events").json()["items"]
    assert [(e["from_status"], e["to_status"]) for e in events] == [
        ("confirmed", "remediated"),
        ("false_positive", "confirmed"),
        ("discovered", "false_positive"),
    ]


def test_status_change_and_events_for_missing_finding_return_404(db_session):
    missing = "00000000-0000-0000-0000-000000000000"
    assert (
        client.patch(f"/api/v1/findings/{missing}/status", json={"status": "confirmed"}).status_code
        == 404
    )
    assert client.get(f"/api/v1/findings/{missing}/events").status_code == 404


def test_get_findings_summary_empty(db_session):
    response = client.get("/api/v1/findings/summary")

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 0
    assert body["by_severity"] == {
        "low": 0,
        "medium": 0,
        "high": 0,
        "critical": 0,
    }
    assert body["by_status"] == {
        "discovered": 0,
        "confirmed": 0,
        "false_positive": 0,
        "remediated": 0,
    }
    assert body["by_target"] == []


def test_get_findings_summary_with_target_filter(db_session):
    _make_finding(db_session, severity=Severity.HIGH)
    _make_finding(
        db_session,
        severity=Severity.LOW,
        status=FindingStatus.CONFIRMED,
        repository="org/other",
    )

    response = client.get(
        "/api/v1/findings/summary",
        params={"target_id": "missing-target"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 0
    assert body["by_severity"]["high"] == 0
    assert body["by_status"]["confirmed"] == 0
    assert body["by_target"] == []


def test_owner_change_is_persisted_filterable_and_audited(db_session):
    finding = _make_finding(db_session)
    _make_finding(db_session, repository="org/unowned")

    response = client.patch(f"/api/v1/findings/{finding.id}/owner", json={"owner": "platform-team"})
    assert response.status_code == 200
    assert response.json()["owner"] == "platform-team"

    db_session.expire_all()
    assert db_session.get(Finding, finding.id).owner == "platform-team"

    listed = client.get("/api/v1/findings?owner=platform-team").json()
    assert listed["total"] == 1
    assert listed["items"][0]["id"] == str(finding.id)

    cleared = client.patch(f"/api/v1/findings/{finding.id}/owner", json={"owner": None})
    assert cleared.json()["owner"] is None

    events = client.get(f"/api/v1/findings/{finding.id}/events").json()["items"]
    assert [(e["type"], e["from_owner"], e["to_owner"]) for e in events] == [
        ("owner_changed", "platform-team", None),
        ("owner_changed", None, "platform-team"),
    ]


def test_note_is_stored_and_returned_in_events(db_session):
    finding = _make_finding(db_session)

    response = client.post(
        f"/api/v1/findings/{finding.id}/notes",
        json={"note": "Rotation scheduled with the payments team"},
    )

    assert response.status_code == 201
    created = response.json()
    events = client.get(f"/api/v1/findings/{finding.id}/events").json()["items"]
    assert events == [created]
    assert created["type"] == "note_added"
    assert created["comment"] == "Rotation scheduled with the payments team"


def test_finding_detail_includes_allowed_transitions(db_session):
    finding = _make_finding(db_session, status=FindingStatus.FALSE_POSITIVE)

    body = client.get(f"/api/v1/findings/{finding.id}").json()

    assert body["allowed_transitions"] == ["confirmed"]
    assert body["owner"] is None
