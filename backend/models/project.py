from __future__ import annotations
from pydantic import BaseModel, Field
from typing import Optional
from .subtitle import SubtitleEntry
from .style import SubtitleStyle
import uuid


class Speaker(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = "Speaker"
    style: SubtitleStyle = Field(default_factory=SubtitleStyle)


class Track(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = "Track 1"
    style: SubtitleStyle = Field(default_factory=SubtitleStyle)
    visible: bool = True


class ProjectData(BaseModel):
    version: str = "1.0"
    video_path: Optional[str] = None
    subtitles: list[SubtitleEntry] = Field(default_factory=list)
    speakers: list[Speaker] = Field(default_factory=list)
    tracks: list[Track] = Field(default_factory=list)
    default_style: SubtitleStyle = Field(default_factory=SubtitleStyle)
