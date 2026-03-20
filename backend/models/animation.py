from __future__ import annotations
from pydantic import BaseModel
from .style import EntryAnimation, ExitAnimation, TransitionConfig, EffectConfig


class AnimationPreset(BaseModel):
    name: str
    transition: TransitionConfig
    effects: EffectConfig
