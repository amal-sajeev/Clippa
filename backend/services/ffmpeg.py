from __future__ import annotations
import asyncio
import json
import subprocess
import shutil
from pathlib import Path
from typing import Optional


def get_ffmpeg_path() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise RuntimeError("FFmpeg not found in PATH")
    return path


def get_ffprobe_path() -> str:
    path = shutil.which("ffprobe")
    if not path:
        raise RuntimeError("FFprobe not found in PATH")
    return path


async def probe_video(video_path: str) -> dict:
    ffprobe = get_ffprobe_path()
    cmd = [
        ffprobe, "-v", "quiet",
        "-print_format", "json",
        "-show_format", "-show_streams",
        video_path
    ]
    proc = await asyncio.create_subprocess_exec(
        *cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
    )
    stdout, stderr = await proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"FFprobe failed: {stderr.decode()}")
    return json.loads(stdout.decode())


def probe_video_sync(video_path: str) -> dict:
    ffprobe = get_ffprobe_path()
    cmd = [
        ffprobe, "-v", "quiet",
        "-print_format", "json",
        "-show_format", "-show_streams",
        video_path
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"FFprobe failed: {result.stderr}")
    return json.loads(result.stdout)


def get_video_info(probe_data: dict) -> dict:
    video_stream = None
    audio_stream = None
    for stream in probe_data.get("streams", []):
        if stream["codec_type"] == "video" and video_stream is None:
            video_stream = stream
        elif stream["codec_type"] == "audio" and audio_stream is None:
            audio_stream = stream

    fmt = probe_data.get("format", {})
    duration = float(fmt.get("duration", 0))

    info = {
        "duration": duration,
        "duration_ms": int(duration * 1000),
        "file_size": int(fmt.get("size", 0)),
        "format_name": fmt.get("format_name", ""),
    }

    if video_stream:
        info.update({
            "width": int(video_stream.get("width", 0)),
            "height": int(video_stream.get("height", 0)),
            "codec": video_stream.get("codec_name", ""),
            "fps": _parse_fps(video_stream.get("r_frame_rate", "30/1")),
            "pixel_format": video_stream.get("pix_fmt", ""),
        })

    if audio_stream:
        info["audio"] = {
            "codec": audio_stream.get("codec_name", ""),
            "sample_rate": int(audio_stream.get("sample_rate", 0)),
            "channels": int(audio_stream.get("channels", 0)),
        }

    return info


def _parse_fps(fps_str: str) -> float:
    try:
        if "/" in fps_str:
            num, den = fps_str.split("/")
            return round(float(num) / float(den), 3)
        return float(fps_str)
    except (ValueError, ZeroDivisionError):
        return 30.0


async def render_video(
    input_path: str,
    output_path: str,
    ass_path: str,
    options: dict,
    progress_callback=None,
) -> asyncio.subprocess.Process:
    ffmpeg = get_ffmpeg_path()
    cmd = [ffmpeg, "-y"]

    render_mode = options.get("render_mode", "normal")
    width = options.get("width")
    height = options.get("height")

    if render_mode == "subtitles_only":
        bg_color = options.get("bg_color", "#00FF00")
        transparent = options.get("transparent", False)
        duration = options.get("duration", 10)
        w = width or 1920
        h = height or 1080
        if transparent:
            color_spec = f"color=c=black@0.0:s={w}x{h}:d={duration}:r={options.get('fps', 30)}"
        else:
            hex_c = bg_color.lstrip("#")
            color_spec = f"color=c=0x{hex_c}:s={w}x{h}:d={duration}:r={options.get('fps', 30)}"
        cmd += ["-f", "lavfi", "-i", color_spec]
    else:
        cmd += ["-i", input_path]

    ass_escaped = ass_path.replace("\\", "/").replace(":", "\\:")
    vf = f"ass='{ass_escaped}'"

    if width and height and render_mode != "subtitles_only":
        vf += f",scale={width}:{height}"

    cmd += ["-vf", vf]

    codec = options.get("codec", "libx264")
    cmd += ["-c:v", codec]

    if codec in ("libx264", "libx265", "h264_nvenc", "hevc_nvenc"):
        crf = options.get("crf", 18)
        preset = options.get("preset", "medium")
        if "nvenc" in codec:
            cmd += ["-cq", str(crf), "-preset", preset]
        else:
            cmd += ["-crf", str(crf), "-preset", preset]
    elif codec == "libvpx-vp9":
        cmd += ["-crf", str(options.get("crf", 30)), "-b:v", "0"]
    elif codec == "libsvtav1":
        cmd += ["-crf", str(options.get("crf", 30))]
    elif codec == "prores_ks":
        cmd += ["-profile:v", "4444", "-pix_fmt", "yuva444p10le"]

    pix_fmt = options.get("pixel_format")
    if pix_fmt and codec != "prores_ks":
        cmd += ["-pix_fmt", pix_fmt]

    fps = options.get("fps")
    if fps:
        cmd += ["-r", str(fps)]

    if render_mode == "subtitles_only" and options.get("no_audio", True):
        cmd += ["-an"]
    else:
        audio_codec = options.get("audio_codec", "copy")
        if audio_codec == "copy":
            cmd += ["-c:a", "copy"]
        elif audio_codec == "none":
            cmd += ["-an"]
        else:
            cmd += ["-c:a", audio_codec]
            audio_bitrate = options.get("audio_bitrate", "192k")
            cmd += ["-b:a", audio_bitrate]

    cmd.append(output_path)

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    return proc


async def read_render_progress(proc, duration_ms: int, progress_callback):
    """Parse FFmpeg stderr for progress, calling callback with percentage."""
    buffer = b""
    while True:
        chunk = await proc.stderr.read(1024)
        if not chunk:
            break
        buffer += chunk
        lines = buffer.split(b"\r")
        buffer = lines[-1]
        for line in lines[:-1]:
            text = line.decode("utf-8", errors="replace")
            if "time=" in text:
                try:
                    time_str = text.split("time=")[1].split()[0]
                    parts = time_str.split(":")
                    current_ms = (
                        int(parts[0]) * 3600000
                        + int(parts[1]) * 60000
                        + float(parts[2]) * 1000
                    )
                    pct = min(100, (current_ms / duration_ms) * 100) if duration_ms > 0 else 0
                    if progress_callback:
                        await progress_callback(pct, current_ms)
                except (IndexError, ValueError):
                    pass
