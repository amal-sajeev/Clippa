from __future__ import annotations
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from pathlib import Path
from backend.services.ffmpeg import probe_video, get_video_info
import mimetypes

router = APIRouter(prefix="/api/video", tags=["video"])


@router.post("/load")
async def load_video(data: dict):
    path = data.get("path", "")
    if not path or not Path(path).exists():
        raise HTTPException(404, "Video file not found")
    probe = await probe_video(path)
    info = get_video_info(probe)
    info["path"] = path
    return info


@router.get("/stream")
async def stream_video(path: str):
    file_path = Path(path)
    if not file_path.exists():
        raise HTTPException(404, "Video file not found")

    mime = mimetypes.guess_type(str(file_path))[0] or "video/mp4"

    return FileResponse(
        str(file_path),
        media_type=mime,
        headers={
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-cache",
        },
    )
