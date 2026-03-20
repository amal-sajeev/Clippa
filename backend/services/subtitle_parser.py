from __future__ import annotations
import pysubs2
from pathlib import Path
from backend.models.subtitle import SubtitleEntry


def import_subtitles(file_path: str) -> list[SubtitleEntry]:
    subs = pysubs2.load(file_path)
    entries = []
    for event in subs:
        if event.type == "Dialogue":
            entries.append(SubtitleEntry(
                start_ms=event.start,
                end_ms=event.end,
                text=event.plaintext,
            ))
    return entries


def export_srt(subtitles: list[SubtitleEntry], output_path: str):
    subs = pysubs2.SSAFile()
    for entry in subtitles:
        event = pysubs2.SSAEvent(
            start=entry.start_ms,
            end=entry.end_ms,
            text=entry.text.replace("\n", "\\N"),
        )
        subs.append(event)
    subs.save(output_path, format_="srt")


def export_ass(subtitles: list[SubtitleEntry], output_path: str):
    subs = pysubs2.SSAFile()
    for entry in subtitles:
        event = pysubs2.SSAEvent(
            start=entry.start_ms,
            end=entry.end_ms,
            text=entry.text.replace("\n", "\\N"),
        )
        subs.append(event)
    subs.save(output_path, format_="ass")
