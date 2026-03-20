"""Generate ASS subtitle files with multi-stroke layering and animation tags."""
from __future__ import annotations
from backend.models.style import SubtitleStyle, Stroke, Shadow, EntryAnimation, ExitAnimation


def _color_to_ass(hex_color: str, opacity: float = 1.0) -> str:
    """Convert #RRGGBB + opacity to ASS &HAABBGGRR format."""
    hex_color = hex_color.lstrip("#")
    if len(hex_color) == 6:
        r, g, b = hex_color[0:2], hex_color[2:4], hex_color[4:6]
    else:
        r, g, b = "FF", "FF", "FF"
    alpha = int((1.0 - opacity) * 255)
    return f"&H{alpha:02X}{b}{g}{r}"


def _ms_to_ass_time(ms: int) -> str:
    h = ms // 3600000
    m = (ms % 3600000) // 60000
    s = (ms % 60000) // 1000
    cs = (ms % 1000) // 10
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _build_transition_tags(style: SubtitleStyle, start_ms: int, end_ms: int) -> str:
    """Build ASS override tags for entry/exit animations."""
    tags = ""
    t = style.transition
    duration = end_ms - start_ms

    if t.entry == EntryAnimation.FADE_IN or t.exit == ExitAnimation.FADE_OUT:
        fade_in = t.entry_duration if t.entry == EntryAnimation.FADE_IN else 0
        fade_out = t.exit_duration if t.exit == ExitAnimation.FADE_OUT else 0
        tags += f"\\fad({fade_in},{fade_out})"

    if t.entry == EntryAnimation.BLUR_IN:
        tags += f"\\blur20\\t(0,{t.entry_duration},\\blur0)"

    if t.exit == ExitAnimation.BLUR_OUT:
        exit_start = duration - t.exit_duration
        tags += f"\\t({exit_start},{duration},\\blur20)"

    if t.entry == EntryAnimation.SCALE_UP:
        tags += f"\\fscx10\\fscy10\\t(0,{t.entry_duration},\\fscx100\\fscy100)"

    if t.entry == EntryAnimation.SCALE_DOWN:
        tags += f"\\fscx200\\fscy200\\t(0,{t.entry_duration},\\fscx100\\fscy100)"

    if t.exit == ExitAnimation.SCALE_UP:
        exit_start = duration - t.exit_duration
        tags += f"\\t({exit_start},{duration},\\fscx200\\fscy200)"

    if t.exit == ExitAnimation.SCALE_DOWN:
        exit_start = duration - t.exit_duration
        tags += f"\\t({exit_start},{duration},\\fscx10\\fscy10)"

    if t.entry == EntryAnimation.ROTATE_IN:
        tags += f"\\frz90\\t(0,{t.entry_duration},\\frz0)"

    if t.exit == ExitAnimation.ROTATE_OUT:
        exit_start = duration - t.exit_duration
        tags += f"\\t({exit_start},{duration},\\frz-90)"

    if t.entry == EntryAnimation.SLIDE_LEFT:
        tags += f"\\fad({t.entry_duration},0)"
    if t.entry == EntryAnimation.SLIDE_RIGHT:
        tags += f"\\fad({t.entry_duration},0)"
    if t.entry == EntryAnimation.SLIDE_BOTTOM:
        tags += f"\\fad({t.entry_duration},0)"
    if t.entry == EntryAnimation.SLIDE_TOP:
        tags += f"\\fad({t.entry_duration},0)"

    if t.exit == ExitAnimation.SLIDE_LEFT:
        tags += f"\\fad(0,{t.exit_duration})"
    if t.exit == ExitAnimation.SLIDE_RIGHT:
        tags += f"\\fad(0,{t.exit_duration})"
    if t.exit == ExitAnimation.SLIDE_BOTTOM:
        tags += f"\\fad(0,{t.exit_duration})"
    if t.exit == ExitAnimation.SLIDE_TOP:
        tags += f"\\fad(0,{t.exit_duration})"

    if t.entry == EntryAnimation.BOUNCE:
        tags += f"\\fad({t.entry_duration},0)"

    if t.entry == EntryAnimation.DROP:
        tags += f"\\fad({t.entry_duration},0)"

    if t.entry == EntryAnimation.TYPEWRITER:
        tags += f"\\fad({t.entry_duration},0)"

    return tags


def _alignment_to_ass(style: SubtitleStyle) -> int:
    """Convert position config to ASS alignment number (numpad style)."""
    pos = style.position
    h = {"left": 0, "center": 1, "right": 2}.get(pos.alignment.value, 1)
    v = {"bottom": 0, "middle": 1, "top": 2}.get(pos.vertical.value, 0)
    return v * 3 + h + 1


def generate_ass(project: dict, options: dict = None) -> str:
    """Generate a complete ASS file with multi-stroke layering."""
    options = options or {}
    width = options.get("width", 1920)
    height = options.get("height", 1080)

    subtitles = project.get("subtitles", [])
    speakers = {s["id"]: s for s in project.get("speakers", [])}
    tracks = {t["id"]: t for t in project.get("tracks", [])}
    default_style = project.get("default_style", {})

    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {width}",
        f"PlayResY: {height}",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
        "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
        "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding",
    ]

    style_defs = {}

    def _get_style(sub: dict) -> SubtitleStyle:
        speaker_id = sub.get("speaker_id")
        if speaker_id and speaker_id in speakers:
            s = speakers[speaker_id].get("style", default_style)
        else:
            track_id = sub.get("track_id")
            if track_id and track_id in tracks:
                s = tracks[track_id].get("style", default_style)
            else:
                s = default_style
        override = sub.get("style_override")
        if override:
            merged = {**s, **override} if isinstance(s, dict) else s
            return SubtitleStyle(**merged) if isinstance(merged, dict) else SubtitleStyle(**s)
        return SubtitleStyle(**s) if isinstance(s, dict) else SubtitleStyle()

    def _register_styles(style_name: str, style: SubtitleStyle):
        if style_name in style_defs:
            return
        style_defs[style_name] = True
        align = _alignment_to_ass(style)
        pos = style.position
        ml = int(pos.margin_left)
        mr = int(pos.margin_right)
        mv = int(pos.margin_vertical)
        bold = -1 if style.bold else 0
        italic = -1 if style.italic else 0
        spacing = style.letter_spacing

        for i, stroke in enumerate(reversed(style.strokes)):
            sname = f"{style_name}_S{len(style.strokes)-1-i}"
            outline_color = _color_to_ass(stroke.color, stroke.opacity)
            primary_color = _color_to_ass(stroke.color, stroke.opacity)
            line = (
                f"Style: {sname},{style.font_family},{style.font_size},"
                f"{primary_color},{primary_color},{outline_color},&H00000000,"
                f"{bold},{italic},0,0,100,100,{spacing},0,1,"
                f"{stroke.width},0,{align},{ml},{mr},{mv},1"
            )
            lines.append(line)

        shadow_val = 0
        back_color = "&H00000000"
        if style.shadows:
            s0 = style.shadows[0]
            shadow_val = max(abs(s0.offset_x), abs(s0.offset_y))
            back_color = _color_to_ass(s0.color, s0.opacity)

        primary_color = _color_to_ass(style.color, style.opacity)
        outline_color = "&H00000000"
        line = (
            f"Style: {style_name},{style.font_family},{style.font_size},"
            f"{primary_color},{_color_to_ass(style.secondary_color)},{outline_color},{back_color},"
            f"{bold},{italic},0,0,100,100,{spacing},0,1,"
            f"0,{shadow_val},{align},{ml},{mr},{mv},1"
        )
        lines.append(line)

    hidden_track_ids = {
        tid for tid, t in tracks.items() if not t.get("visible", True)
    }

    collected_styles = []
    for idx, sub in enumerate(subtitles):
        if sub.get("track_id") in hidden_track_ids:
            continue
        style = _get_style(sub)
        style_name = f"Sub{idx}"
        collected_styles.append((style_name, style, sub))

    for style_name, style, sub in collected_styles:
        _register_styles(style_name, style)

    lines.append("")
    lines.append("[Events]")
    lines.append(
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"
    )

    for style_name, style, sub in collected_styles:
        start = _ms_to_ass_time(sub["start_ms"])
        end = _ms_to_ass_time(sub["end_ms"])
        text = sub.get("text", "").replace("\n", "\\N")
        transition_tags = _build_transition_tags(
            style, sub["start_ms"], sub["end_ms"]
        )

        override_prefix = ""
        pos = style.position
        if pos.vertical.value == "custom" and pos.custom_y is not None:
            x = pos.custom_x if pos.custom_x is not None else width // 2
            override_prefix = f"\\pos({int(x)},{int(pos.custom_y)})"

        tag_block = ""
        if transition_tags or override_prefix:
            tag_block = "{" + override_prefix + transition_tags + "}"

        for i, stroke in enumerate(reversed(style.strokes)):
            sname = f"{style_name}_S{len(style.strokes)-1-i}"
            layer = i
            lines.append(
                f"Dialogue: {layer},{start},{end},{sname},,0,0,0,,{tag_block}{text}"
            )

        top_layer = len(style.strokes)
        lines.append(
            f"Dialogue: {top_layer},{start},{end},{style_name},,0,0,0,,{tag_block}{text}"
        )

    return "\n".join(lines) + "\n"
