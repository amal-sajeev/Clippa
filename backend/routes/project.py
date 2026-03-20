from __future__ import annotations
from fastapi import APIRouter, HTTPException
from backend.models.project import ProjectData
from pathlib import Path
import json

router = APIRouter(prefix="/api/project", tags=["project"])


@router.post("/save")
async def save_project(data: dict):
    path = data.get("path", "")
    project = data.get("project", {})
    if not path:
        raise HTTPException(400, "Path required")

    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(project, f, indent=2, ensure_ascii=False)
    return {"success": True, "path": path}


@router.post("/load")
async def load_project(data: dict):
    path = data.get("path", "")
    if not path or not Path(path).exists():
        raise HTTPException(404, "Project file not found")

    with open(path, "r", encoding="utf-8") as f:
        project = json.load(f)
    return project
