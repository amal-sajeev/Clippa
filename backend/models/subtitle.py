from __future__ import annotations
from pydantic import BaseModel, Field
from typing import Optional
import uuid


class SubtitleEntry(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    start_ms: int = 0
    end_ms: int = 2000
    text: str = ""
    speaker_id: Optional[str] = None
    track_id: Optional[str] = None
    style_override: Optional[dict] = None

    @property
    def start_seconds(self) -> float:
        return self.start_ms / 1000.0

    @property
    def end_seconds(self) -> float:
        return self.end_ms / 1000.0
