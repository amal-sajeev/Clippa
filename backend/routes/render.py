from __future__ import annotations
from fastapi import APIRouter, WebSocket
from backend.services.ffmpeg import render_video, read_render_progress
from backend.services.ass_generator import generate_ass
from backend.services.effects_pipeline import has_effects, build_two_pass_command
import asyncio
import tempfile
import os

router = APIRouter(prefix="/api/render", tags=["render"])


@router.websocket("/ws")
async def render_ws(websocket: WebSocket):
    await websocket.accept()
    cleanup_files = []
    try:
        data = await websocket.receive_json()
        project = data.get("project", {})
        options = data.get("options", {})
        output_path = data.get("output_path", "")

        if not output_path:
            await websocket.send_json({"error": "Output path required"})
            return

        video_path = project.get("video_path", "")
        duration_ms = options.get("duration_ms", 0)

        ass_tmp = tempfile.NamedTemporaryFile(
            delete=False, suffix=".ass", mode="w", encoding="utf-8"
        )
        cleanup_files.append(ass_tmp.name)

        ass_content = generate_ass(project, options)
        ass_tmp.write(ass_content)
        ass_tmp.close()

        await websocket.send_json({"status": "rendering", "progress": 0})

        async def on_progress(pct, current_ms):
            await websocket.send_json({
                "status": "rendering",
                "progress": round(pct, 1),
                "current_ms": int(current_ms),
            })

        options["duration"] = duration_ms / 1000.0 if duration_ms else 10

        default_style = project.get("default_style", {})
        effects = default_style.get("effects", {})
        use_two_pass = has_effects(effects) and options.get("render_mode") != "subtitles_only"

        if use_two_pass:
            commands, intermediate = build_two_pass_command(
                video_path, ass_tmp.name, output_path, effects, options
            )
            cleanup_files.append(intermediate)

            await websocket.send_json({"status": "rendering", "progress": 0, "phase": "pass1"})
            pass1_proc = await asyncio.create_subprocess_exec(
                *commands[0],
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            await read_render_progress(pass1_proc, duration_ms, on_progress)
            await pass1_proc.wait()

            if pass1_proc.returncode != 0:
                stderr = (await pass1_proc.stderr.read()).decode("utf-8", errors="replace")
                await websocket.send_json({"status": "error", "error": f"Pass 1 failed: {stderr[-1000:]}"})
                return

            await websocket.send_json({"status": "rendering", "progress": 50, "phase": "pass2"})
            pass2_proc = await asyncio.create_subprocess_exec(
                *commands[1],
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )

            async def pass2_progress(pct, current_ms):
                await websocket.send_json({
                    "status": "rendering",
                    "progress": round(50 + pct / 2, 1),
                    "current_ms": int(current_ms),
                })

            await read_render_progress(pass2_proc, duration_ms, pass2_progress)
            await pass2_proc.wait()

            if pass2_proc.returncode == 0:
                await websocket.send_json({
                    "status": "complete", "progress": 100, "output_path": output_path,
                })
            else:
                stderr = (await pass2_proc.stderr.read()).decode("utf-8", errors="replace")
                await websocket.send_json({"status": "error", "error": f"Pass 2 failed: {stderr[-1000:]}"})
        else:
            proc = await render_video(
                video_path, output_path, ass_tmp.name, options
            )
            await read_render_progress(proc, duration_ms, on_progress)
            await proc.wait()

            if proc.returncode == 0:
                await websocket.send_json({
                    "status": "complete", "progress": 100, "output_path": output_path,
                })
            else:
                stderr = (await proc.stderr.read()).decode("utf-8", errors="replace")
                await websocket.send_json({
                    "status": "error",
                    "error": stderr[-2000:] if len(stderr) > 2000 else stderr,
                })

    except Exception as e:
        try:
            await websocket.send_json({"status": "error", "error": str(e)})
        except Exception:
            pass
    finally:
        for f in cleanup_files:
            try:
                os.unlink(f)
            except Exception:
                pass
        try:
            await websocket.close()
        except Exception:
            pass
