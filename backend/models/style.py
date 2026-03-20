from __future__ import annotations
from pydantic import BaseModel, Field
from enum import Enum
from typing import Optional


class Alignment(str, Enum):
    LEFT = "left"
    CENTER = "center"
    RIGHT = "right"


class VerticalPosition(str, Enum):
    TOP = "top"
    MIDDLE = "middle"
    BOTTOM = "bottom"
    CUSTOM = "custom"


class JoinStyle(str, Enum):
    ROUND = "round"
    BEVEL = "bevel"
    MITER = "miter"


class Stroke(BaseModel):
    width: float = 4.0
    color: str = "#000000"
    opacity: float = 1.0
    join: JoinStyle = JoinStyle.ROUND


class Shadow(BaseModel):
    offset_x: float = 2.0
    offset_y: float = 2.0
    blur: float = 4.0
    color: str = "#000000"
    opacity: float = 0.8


class BackgroundBox(BaseModel):
    enabled: bool = False
    color: str = "#000000"
    opacity: float = 0.6
    padding_h: float = 12.0
    padding_v: float = 6.0
    border_radius: float = 4.0
    border_color: str = "#000000"
    border_width: float = 0.0


class Position(BaseModel):
    alignment: Alignment = Alignment.CENTER
    vertical: VerticalPosition = VerticalPosition.BOTTOM
    custom_y: Optional[float] = None
    custom_x: Optional[float] = None
    margin_left: float = 20.0
    margin_right: float = 20.0
    margin_vertical: float = 50.0


class EntryAnimation(str, Enum):
    NONE = "none"
    FADE_IN = "fade_in"
    SLIDE_LEFT = "slide_left"
    SLIDE_RIGHT = "slide_right"
    SLIDE_BOTTOM = "slide_bottom"
    SLIDE_TOP = "slide_top"
    SCALE_UP = "scale_up"
    SCALE_DOWN = "scale_down"
    BLUR_IN = "blur_in"
    TYPEWRITER = "typewriter"
    BOUNCE = "bounce"
    DROP = "drop"
    ROTATE_IN = "rotate_in"


class ExitAnimation(str, Enum):
    NONE = "none"
    FADE_OUT = "fade_out"
    SLIDE_LEFT = "slide_left"
    SLIDE_RIGHT = "slide_right"
    SLIDE_BOTTOM = "slide_bottom"
    SLIDE_TOP = "slide_top"
    SCALE_UP = "scale_up"
    SCALE_DOWN = "scale_down"
    BLUR_OUT = "blur_out"
    ROTATE_OUT = "rotate_out"


class TransitionConfig(BaseModel):
    entry: EntryAnimation = EntryAnimation.NONE
    entry_duration: int = 300
    exit: ExitAnimation = ExitAnimation.NONE
    exit_duration: int = 300


class EffectConfig(BaseModel):
    gaussian_blur: float = 0.0
    outer_glow: float = 0.0
    outer_glow_color: str = "#FFFFFF"
    neon_glow: float = 0.0
    neon_glow_color: str = "#00FFFF"
    chromatic_aberration: float = 0.0
    glitch_intensity: float = 0.0
    pixelate: float = 0.0


class SubtitleStyle(BaseModel):
    font_family: str = "Arial"
    font_size: float = 48.0
    bold: bool = True
    italic: bool = False
    color: str = "#FFFFFF"
    opacity: float = 1.0
    letter_spacing: float = 0.0
    secondary_color: str = "#FFFF00"
    strokes: list[Stroke] = Field(default_factory=lambda: [Stroke()])
    shadows: list[Shadow] = Field(default_factory=lambda: [Shadow()])
    background_box: BackgroundBox = Field(default_factory=BackgroundBox)
    position: Position = Field(default_factory=Position)
    transition: TransitionConfig = Field(default_factory=TransitionConfig)
    effects: EffectConfig = Field(default_factory=EffectConfig)
