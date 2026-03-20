from __future__ import annotations
import os
import sys
from pathlib import Path
from functools import lru_cache

FONT_EXTENSIONS = {".ttf", ".otf", ".ttc", ".woff", ".woff2"}

WINDOWS_FONT_DIRS = [
    Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts",
    Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "Windows" / "Fonts",
]

STYLE_SUFFIXES = [
    " Bold Italic", " Bold", " Italic",
    " Light Italic", " Light",
    " Thin Italic", " Thin",
    " Medium Italic", " Medium",
    " SemiBold Italic", " SemiBold", " Semibold Italic", " Semibold",
    " ExtraBold Italic", " ExtraBold", " ExtraLight Italic", " ExtraLight",
    " DemiBold Italic", " DemiBold", " Demi",
    " Black Italic", " Black", " Heavy", " Regular",
    " Condensed Bold Italic", " Condensed Bold",
    " Condensed Italic", " Condensed",
    " Narrow Bold Italic", " Narrow Bold",
    " Narrow Italic", " Narrow",
]


def _read_font_registry() -> dict[str, str]:
    """Map lowercase font filename -> display name from the Windows registry."""
    if sys.platform != "win32":
        return {}

    import winreg
    mapping: dict[str, str] = {}

    registry_keys = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"),
    ]

    for hive, subkey in registry_keys:
        try:
            key = winreg.OpenKey(hive, subkey)
            i = 0
            while True:
                try:
                    name, filename, _ = winreg.EnumValue(key, i)
                    for tag in [" (TrueType)", " (OpenType)", " (TrueType Collection)"]:
                        if name.endswith(tag):
                            name = name[: -len(tag)]
                            break
                    fname = Path(filename).name.lower()
                    mapping[fname] = name
                    i += 1
                except OSError:
                    break
            winreg.CloseKey(key)
        except OSError:
            continue

    return mapping


@lru_cache(maxsize=1)
def list_system_fonts() -> list[dict]:
    registry = _read_font_registry()
    fonts = []
    seen: set[str] = set()

    for font_dir in WINDOWS_FONT_DIRS:
        if not font_dir.exists():
            continue
        for f in font_dir.iterdir():
            if f.suffix.lower() in FONT_EXTENSIONS and f.name.lower() not in seen:
                seen.add(f.name.lower())
                display_name = registry.get(f.name.lower(), f.stem)
                fonts.append({
                    "name": display_name,
                    "file": str(f),
                    "path": str(f),
                })

    fonts.sort(key=lambda x: x["name"].lower())
    return fonts


def _strip_style(name: str) -> str:
    for suffix in STYLE_SUFFIXES:
        if name.endswith(suffix):
            return name[: -len(suffix)]
    return name


def get_font_families() -> list[str]:
    fonts = list_system_fonts()
    families: set[str] = set()
    for font in fonts:
        name = font["name"]
        if " & " in name:
            parts = name.split(" & ")
        else:
            parts = [name]
        for part in parts:
            family = _strip_style(part)
            if family:
                families.add(family)
    return sorted(families, key=str.lower)
