#!/usr/bin/env python3
"""Audit WCAG contrast for the bundled diary theme palettes.

The audit follows the token aliases used by content-engine.js. It deliberately
separates text contrast (4.5:1) from non-text icon contrast (3:1).
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "apk-unpacked/assets/content/configs/config_skin.json"
ALIASES = {
    "primary": "chPrimary",
    "assist": "chAssist",
    "bg": "chBg",
    "card": "chCard",
    "dialog": "chDialog",
    "text": "chText",
}


def resolve(value, skin, depth=0):
    if value is None or depth > 5:
        return None
    value = str(value).strip()
    if value == "white":
        return "#ffffff"
    if value == "black":
        return "#000000"
    if value == "transparent":
        return None
    if re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        return value.lower()
    match = re.fullmatch(r"([a-zA-Z]+)(?:-(\d{1,3}))?", value)
    if not match:
        return None
    name, alpha = match.groups()
    if name in ("white", "black"):
        color = "#ffffff" if name == "white" else "#000000"
    elif name in ALIASES:
        color = resolve(skin.get(ALIASES[name]), skin, depth + 1)
    else:
        return None
    if not color:
        return None
    if alpha is not None:
        return f"rgba({int(color[1:3], 16)}, {int(color[3:5], 16)}, {int(color[5:7], 16)}, {min(100, int(alpha)) / 100:.3f})"
    return color


def rgba(value):
    if not value:
        return None
    if re.fullmatch(r"#[0-9a-f]{6}", value):
        return (*[int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)], 1.0)
    match = re.fullmatch(r"rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*(?:,\s*(\d*\.?\d+)\s*)?\)", value)
    if not match:
        return None
    r, g, b, a = match.groups()
    return (float(r) / 255, float(g) / 255, float(b) / 255, float(a) if a else 1.0)


def composite(foreground, background):
    fg, bg = rgba(foreground), rgba(background)
    if not fg or not bg:
        return None
    alpha = fg[3]
    rgb = [fg[i] * alpha + bg[i] * (1 - alpha) for i in range(3)]
    return "#" + "".join(f"{round(max(0, min(1, c)) * 255):02x}" for c in rgb)


def luminance(color):
    channels = rgba(color)
    if not channels:
        return None
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels[:3]]
    return sum(c * w for c, w in zip(linear, (0.2126, 0.7152, 0.0722)))


def contrast(foreground, background):
    fg = composite(foreground, background) if foreground and foreground.startswith("rgba") else foreground
    a, b = luminance(fg), luminance(background)
    if a is None or b is None:
        return None
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


def audit(skin):
    raw = skin
    light = bool(raw.get("light", False))
    bg = resolve(raw.get("chBg"), raw) or ("#f5f5f7" if light else "#15161c")
    card = resolve(raw.get("chCard"), raw) or ("#ffffff" if light else "#333333")
    dialog = resolve(raw.get("chDialog"), raw) or card
    text = resolve(raw.get("chText"), raw) or ("#1b1b1f" if light else "#ffffff")
    primary = resolve(raw.get("chPrimary"), raw) or "#7a7cf0"
    menu = resolve(raw.get("chMenuIcon"), raw) or primary

    findings = []
    for label, foreground, background, minimum in (
        ("text/background", text, bg, 4.5),
        ("text/card", text, card, 4.5),
        ("text/dialog", text, dialog, 4.5),
        ("menu-icon/card", menu, card, 3.0),
    ):
        ratio = contrast(foreground, background)
        if ratio is not None and ratio < minimum:
            findings.append({
                "theme": raw.get("skinId", "<unknown>"),
                "surface": label,
                "ratio": round(ratio, 2),
                "minimum": minimum,
                "foreground": foreground,
                "background": background,
            })
    return findings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--strict", action="store_true", help="exit non-zero for any contrast finding")
    args = parser.parse_args()

    try:
        config = json.loads(CONFIG.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Cannot read {CONFIG.relative_to(ROOT)}: {exc}")

    skins = config.get("skins", [])
    findings = [item for skin in skins for item in audit(skin)]
    text_findings = [item for item in findings if item["surface"].startswith("text/")]
    icon_findings = [item for item in findings if item["surface"] == "menu-icon/card"]

    print(f"Theme contrast audit: {len(skins)} themes")
    print(f"Text contrast findings (< 4.5:1): {len(text_findings)}")
    print(f"Menu icon findings (< 3:1): {len(icon_findings)}")
    for item in findings:
        print(
            f"  {item['theme']}: {item['surface']} "
            f"{item['ratio']}:1 (minimum {item['minimum']}:1)"
        )

    if args.strict and findings:
        raise SystemExit(1)
    if text_findings:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
