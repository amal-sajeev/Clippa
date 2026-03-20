from __future__ import annotations
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pathlib import Path

from backend.routes import video, subtitles, fonts, project, render

app = FastAPI(title="ClippaClippa")

app.include_router(video.router)
app.include_router(subtitles.router)
app.include_router(fonts.router)
app.include_router(project.router)
app.include_router(render.router)

FRONTEND_DIR = Path(__file__).parent.parent / "frontend"

app.mount("/css", StaticFiles(directory=str(FRONTEND_DIR / "css")), name="css")
app.mount("/js", StaticFiles(directory=str(FRONTEND_DIR / "js")), name="js")


@app.get("/")
async def index():
    return FileResponse(str(FRONTEND_DIR / "index.html"))
