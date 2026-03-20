from __future__ import annotations
from fastapi import APIRouter, HTTPException, UploadFile, File
from backend.models.subtitle import SubtitleEntry
from backend.services.subtitle_parser import import_subtitles, export_srt, export_ass
from pathlib import Path
import tempfile
import os

router = APIRouter(prefix="/api/subtitles", tags=["subtitles"])


@router.post("/import")
async def import_subtitle_file(data: dict):
    path = data.get("path", "")
    if not path or not Path(path).exists():
        raise HTTPException(404, "Subtitle file not found")

    try:
        entries = import_subtitles(path)
        return {"subtitles": [e.model_dump() for e in entries]}
    except Exception as e:
        raise HTTPException(400, f"Failed to parse subtitle file: {e}")


@router.post("/import-upload")
async def import_subtitle_upload(file: UploadFile = File(...)):
    suffix = Path(file.filename or "subs.srt").suffix
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        content = await file.read()
        tmp.write(content)
        tmp_path = tmp.name

    try:
        entries = import_subtitles(tmp_path)
        return {"subtitles": [e.model_dump() for e in entries]}
    except Exception as e:
        raise HTTPException(400, f"Failed to parse subtitle file: {e}")
    finally:
        os.unlink(tmp_path)


@router.post("/export")
async def export_subtitle_file(data: dict):
    subs_data = data.get("subtitles", [])
    format_ = data.get("format", "srt")
    output_path = data.get("output_path", "")

    if not output_path:
        raise HTTPException(400, "Output path required")

    entries = [SubtitleEntry(**s) for s in subs_data]

    if format_ == "ass":
        export_ass(entries, output_path)
    else:
        export_srt(entries, output_path)

    return {"success": True, "path": output_path}
