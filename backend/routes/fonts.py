from __future__ import annotations
from fastapi import APIRouter
from backend.services.font_manager import get_font_families

router = APIRouter(prefix="/api/fonts", tags=["fonts"])


@router.get("/families")
async def list_font_families():
    families = get_font_families()
    return {"families": families}
