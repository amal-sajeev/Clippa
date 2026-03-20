"""Two-pass FFmpeg pipeline for subtitle video effects."""
from __future__ import annotations


def build_effects_filter(effects: dict) -> str:
    """Build FFmpeg video filter string for subtitle layer effects."""
    filters = []

    blur = effects.get("gaussian_blur", 0)
    if blur > 0:
        filters.append(f"gblur=sigma={blur}")

    chroma = effects.get("chromatic_aberration", 0)
    if chroma > 0:
        offset = int(chroma)
        filters.append(f"rgbashift=rh={offset}:bh={-offset}")

    glow = effects.get("outer_glow", 0)
    if glow > 0:
        filters.append(f"gblur=sigma={glow}")

    neon = effects.get("neon_glow", 0)
    if neon > 0:
        filters.append(f"eq=brightness=0.1:saturation=1.5")

    pixelate = effects.get("pixelate", 0)
    if pixelate > 0:
        scale_down = max(1, int(pixelate))
        filters.append(
            f"scale=iw/{scale_down}:ih/{scale_down}:flags=neighbor,"
            f"scale=iw*{scale_down}:ih*{scale_down}:flags=neighbor"
        )

    if not filters:
        return ""

    return ",".join(filters)


def has_effects(effects: dict) -> bool:
    """Check if any subtitle effects are active."""
    if not effects:
        return False
    return any(
        effects.get(key, 0) > 0
        for key in [
            "gaussian_blur", "outer_glow", "neon_glow",
            "chromatic_aberration", "glitch_intensity", "pixelate",
        ]
    )


def build_two_pass_command(
    input_path: str,
    ass_path: str,
    output_path: str,
    effects: dict,
    options: dict,
) -> list[list[str]]:
    """Build a two-pass FFmpeg command list for effects rendering.

    Pass 1: Render subtitles onto transparent background
    Pass 2: Apply effects to subtitle layer, overlay on video
    """
    import shutil
    import tempfile

    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    width = options.get("width", 1920)
    height = options.get("height", 1080)
    duration = options.get("duration", 10)

    intermediate = tempfile.mktemp(suffix="_sublayer.mov")

    ass_escaped = ass_path.replace("\\", "/").replace(":", "\\:")

    pass1 = [
        ffmpeg, "-y",
        "-f", "lavfi", "-i",
        f"color=c=black@0.0:s={width}x{height}:d={duration}",
        "-vf", f"ass='{ass_escaped}'",
        "-c:v", "prores_ks", "-profile:v", "4444",
        "-pix_fmt", "yuva444p10le",
        "-an", intermediate,
    ]

    effects_filter = build_effects_filter(effects)
    overlay_filter = (
        f"[1:v]{effects_filter}[fx];" if effects_filter
        else "[1:v]copy[fx];"
    )
    overlay_filter += "[0:v][fx]overlay=format=auto"

    codec = options.get("codec", "libx264")
    crf = options.get("crf", 18)
    preset = options.get("preset", "medium")

    pass2 = [
        ffmpeg, "-y",
        "-i", input_path,
        "-i", intermediate,
        "-filter_complex", overlay_filter,
        "-c:v", codec,
        "-crf", str(crf), "-preset", preset,
        "-c:a", "copy",
        output_path,
    ]

    return [pass1, pass2], intermediate
