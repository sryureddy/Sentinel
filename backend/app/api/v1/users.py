"""User administration. Every route requires the ``users:manage`` permission (admin)."""

from __future__ import annotations

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.v1.schemas.auth import RoleUpdateRequest, UserListResponse, UserResponse
from backend.app.auth.dependencies import AUTH_RESPONSES, require_permission
from backend.app.auth.roles import Permission
from backend.app.database import get_db
from backend.app.models.user import User

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/users",
    tags=["users"],
    dependencies=[Depends(require_permission(Permission.USER_MANAGE))],
    responses=AUTH_RESPONSES,
)


@router.get("", response_model=UserListResponse)
def list_users(db: Session = Depends(get_db)) -> UserListResponse:
    users = db.scalars(select(User).order_by(User.email)).all()
    return UserListResponse(items=[UserResponse.model_validate(user) for user in users])


@router.patch(
    "/{user_id}/role",
    response_model=UserResponse,
    responses={
        404: {"description": "User not found"},
        409: {"description": "Admins cannot change their own role"},
    },
)
def update_user_role(
    user_id: UUID,
    body: RoleUpdateRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(require_permission(Permission.USER_MANAGE)),
) -> User:
    if user_id == admin.id:
        # Prevents an admin from demoting themselves and leaving no admin behind.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You cannot change your own role",
        )

    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    previous = user.role
    user.role = body.role.value
    db.commit()
    db.refresh(user)
    logger.info("User %s role changed %s -> %s by %s", user.id, previous, user.role, admin.id)
    return user
