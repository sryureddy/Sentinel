from fastapi import APIRouter

from backend.app.api.v1.auth import router as auth_router
from backend.app.api.v1.findings import router as findings_router
from backend.app.api.v1.scans import router as scans_router
from backend.app.api.v1.targets import router as targets_router
from backend.app.api.v1.users import router as users_router

router = APIRouter()


@router.get("/version")
def get_version() -> dict[str, str]:
    return {"api_version": "v1"}


router.include_router(auth_router)
router.include_router(findings_router)
router.include_router(scans_router)
router.include_router(targets_router)
router.include_router(users_router)
