from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.api.v1.schemas.finding import (
    FindingEventListResponse,
    FindingEventResponse,
    FindingListResponse,
    FindingNoteCreateRequest,
    FindingOwnerUpdateRequest,
    FindingResponse,
    FindingStatusUpdateRequest,
    FindingSummaryResponse,
)
from backend.app.auth.dependencies import AUTH_RESPONSES, require_permission
from backend.app.auth.roles import Permission
from backend.app.database import get_db
from backend.app.findings.lifecycle import InvalidFindingTransitionError
from backend.app.findings.service import (
    FindingFilters,
    FindingNotFoundError,
    FindingService,
    FindingServiceError,
)
from backend.app.models.finding import OWNER_MAX_LENGTH, FindingSource, FindingStatus, Severity
from backend.app.models.user import User

router = APIRouter(
    prefix="/findings",
    tags=["findings"],
    dependencies=[Depends(require_permission(Permission.READ))],
    responses=AUTH_RESPONSES,
)

MAX_LIMIT = 200
UNAVAILABLE_DETAIL = "Findings are temporarily unavailable"


def get_finding_service(db: Session = Depends(get_db)) -> FindingService:
    return FindingService(db)


@router.get("", response_model=FindingListResponse)
def list_findings(
    severity: Severity | None = Query(default=None),
    status: FindingStatus | None = Query(default=None),
    source: FindingSource | None = Query(default=None),
    repository: str | None = Query(default=None),
    owner: str | None = Query(default=None, max_length=OWNER_MAX_LENGTH),
    limit: int = Query(default=50, ge=1, le=MAX_LIMIT),
    offset: int = Query(default=0, ge=0),
    service: FindingService = Depends(get_finding_service),
) -> FindingListResponse:
    filters = FindingFilters(
        severity=severity,
        status=status,
        source=source,
        repository=repository,
        owner=owner,
    )
    try:
        page = service.list_findings(filters, limit=limit, offset=offset)
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None
    return FindingListResponse(
        items=[FindingResponse.model_validate(item) for item in page.items],
        total=page.total,
        limit=page.limit,
        offset=page.offset,
    )


@router.get("/summary", response_model=FindingSummaryResponse)
def get_findings_summary(
    target_id: str | None = Query(default=None),
    service: FindingService = Depends(get_finding_service),
) -> FindingSummaryResponse:
    try:
        summary = service.get_summary(target_id)
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None

    return FindingSummaryResponse(
        total=summary.total,
        by_severity=summary.by_severity,
        by_status=summary.by_status,
        by_target=[{"target_id": target, "count": count} for target, count in summary.by_target],
    )


@router.get("/{finding_id}", response_model=FindingResponse)
def get_finding(
    finding_id: UUID,
    service: FindingService = Depends(get_finding_service),
) -> FindingResponse:
    try:
        finding = service.get_finding(finding_id)
    except FindingNotFoundError:
        raise HTTPException(status_code=404, detail="Finding not found") from None
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None
    return FindingResponse.model_validate(finding)


@router.patch(
    "/{finding_id}/status",
    response_model=FindingResponse,
    responses={
        404: {"description": "Finding not found"},
        409: {"description": "The status change is not an allowed transition"},
    },
)
def update_finding_status(
    finding_id: UUID,
    body: FindingStatusUpdateRequest,
    service: FindingService = Depends(get_finding_service),
    user: User = Depends(require_permission(Permission.FINDING_TRIAGE)),
) -> FindingResponse:
    try:
        finding = service.change_status(
            finding_id, body.status, comment=body.comment, actor=user.email
        )
    except FindingNotFoundError:
        raise HTTPException(status_code=404, detail="Finding not found") from None
    except InvalidFindingTransitionError as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Invalid status transition: {exc.current.value} -> {exc.requested.value}",
        ) from None
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None
    return FindingResponse.model_validate(finding)


@router.patch(
    "/{finding_id}/owner",
    response_model=FindingResponse,
    responses={404: {"description": "Finding not found"}},
)
def update_finding_owner(
    finding_id: UUID,
    body: FindingOwnerUpdateRequest,
    service: FindingService = Depends(get_finding_service),
    user: User = Depends(require_permission(Permission.FINDING_TRIAGE)),
) -> FindingResponse:
    try:
        finding = service.change_owner(finding_id, body.owner, actor=user.email)
    except FindingNotFoundError:
        raise HTTPException(status_code=404, detail="Finding not found") from None
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None
    return FindingResponse.model_validate(finding)


@router.post(
    "/{finding_id}/notes",
    response_model=FindingEventResponse,
    status_code=status.HTTP_201_CREATED,
    responses={404: {"description": "Finding not found"}},
)
def add_finding_note(
    finding_id: UUID,
    body: FindingNoteCreateRequest,
    service: FindingService = Depends(get_finding_service),
    user: User = Depends(require_permission(Permission.FINDING_TRIAGE)),
) -> FindingEventResponse:
    try:
        event = service.add_note(finding_id, body.note, actor=user.email)
    except FindingNotFoundError:
        raise HTTPException(status_code=404, detail="Finding not found") from None
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None
    return FindingEventResponse.model_validate(event)


@router.get(
    "/{finding_id}/events",
    response_model=FindingEventListResponse,
    responses={404: {"description": "Finding not found"}},
)
def list_finding_events(
    finding_id: UUID,
    service: FindingService = Depends(get_finding_service),
) -> FindingEventListResponse:
    try:
        events = service.list_events(finding_id)
    except FindingNotFoundError:
        raise HTTPException(status_code=404, detail="Finding not found") from None
    except FindingServiceError:
        raise HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL) from None
    return FindingEventListResponse(
        items=[FindingEventResponse.model_validate(event) for event in events]
    )
