#!/usr/bin/env python3
"""Validate the bundled Veda theme catalog and its Android WebView registry."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "apk-unpacked/assets/content"
CATALOG_PATH = CONTENT / "catalog.json"
SKINS_PATH = CONTENT / "configs/config_skin.json"
EMBEDDED_PATH = CONTENT / "configs.js"
ASSETS_PATH = CONTENT / "skins"


def fail(message: str) -> None:
    print(f"ERROR: {message}")
    raise SystemExit(1)


def load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        fail(f"cannot read valid JSON from {path.relative_to(ROOT)}: {exc}")


def load_embedded_registry():
    source = EMBEDDED_PATH.read_text(encoding="utf-8")
    match = re.search(r"window\.__VEDA_CONTENT__\s*=\s*", source)
    if not match:
        fail("window.__VEDA_CONTENT__ assignment not found in configs.js")
    try:
        value, _ = json.JSONDecoder().raw_decode(source[match.end():])
    except json.JSONDecodeError as exc:
        fail(f"embedded registry is not valid JSON: {exc}")
    return value


def main() -> None:
    catalog = load_json(CATALOG_PATH)
    skins_config = load_json(SKINS_PATH)
    embedded = load_embedded_registry()

    errors = []
    described = skins_config.get("skins", [])
    ids = [item.get("skinId") for item in described]
    if any(not value for value in ids):
        errors.append("config_skin.json contains a skin without skinId")
    duplicates = sorted({value for value in ids if ids.count(value) > 1})
    if duplicates:
        errors.append("duplicate skinId values: " + ", ".join(duplicates))

    known = set(ids)
    show_groups = skins_config.get("showList", [])
    for group in show_groups:
        group_id = group.get("identify", "<unnamed>")
        values = group.get("list", [])
        if len(values) != len(set(values)):
            errors.append(f"duplicate skin references in config group {group_id}")
        for skin_id in values:
            if skin_id not in known:
                errors.append(f"config group {group_id} references unknown skinId {skin_id}")

    groups = catalog.get("base", {}).get("skins", {})
    for group, values in groups.items():
        if len(values) != len(set(values)):
            errors.append(f"duplicate local IDs in catalog group {group}")
        for skin_id in values:
            if skin_id not in known:
                errors.append(f"{group}/{skin_id} is not described in config_skin.json")
            image = ASSETS_PATH / group / f"{skin_id}.webp"
            if not image.is_file():
                errors.append(f"catalog image is missing: {image.relative_to(ROOT)}")

    tiles = catalog.get("base", {}).get("skinTiles", {})
    for group, values in tiles.items():
        for skin_id in values:
            image = ASSETS_PATH / group / f"{skin_id}_tile.webp"
            if not image.is_file():
                errors.append(f"catalog tile is missing: {image.relative_to(ROOT)}")

    embedded_catalog = embedded.get("catalog")
    embedded_skins = embedded.get("configs", {}).get("config_skin")
    if embedded_catalog != catalog:
        errors.append("configs.js embedded catalog differs from catalog.json")
    if embedded_skins != skins_config:
        errors.append("configs.js embedded config_skin differs from config_skin.json")

    # Read the generated engine once; both contrast and reset checks use it.
    engine_path = ROOT / "apk-unpacked/assets/js/content-engine.js"
    try:
        engine_source = engine_path.read_text(encoding="utf-8")
    except OSError as exc:
        errors.append(f"cannot read theme engine: {exc}")
        engine_source = ""

    # Text on theme accents must use a real WCAG contrast comparison,
    # not the old approximate luminance threshold.
    contrast_match = re.search(
        r"function contrastText\\(hex,[\\s\\S]*?\\n\\}",
        engine_source,
    )
    if not contrast_match:
        errors.append("cannot locate contrastText()")
    else:
        contrast_source = contrast_match.group(0)
        if "Math.max(bg, lum)" not in contrast_source or "Math.min(bg, lum)" not in contrast_source:
            errors.append("contrastText() does not compare WCAG contrast ratios")
        if "0.04045" not in contrast_source:
            errors.append("contrastText() is missing WCAG sRGB linearization")

    # Keep theme reset complete: every variable produced by skinVars() must be
    # removed by resetSkin(), otherwise stale colors survive after switching back.
    skin_match = re.search(
        r"function skinVars\(p\)\s*\{[\s\S]*?return\s*\{([\s\S]*?)\n\s*\};",
        engine_source,
    )
    reset_match = re.search(
        r"const RESET_VARS\s*=\s*\[([\s\S]*?)\];",
        engine_source,
    )
    if not skin_match:
        errors.append("cannot locate skinVars() CSS variable map")
    elif not reset_match:
        errors.append("cannot locate RESET_VARS list")
    else:
        produced = set(re.findall(r"['\"](--[a-zA-Z0-9_-]+)['\"]\s*:", skin_match.group(1)))
        reset = set(re.findall(r"['\"](--[a-zA-Z0-9_-]+)['\"]", reset_match.group(1)))
        missing_reset = sorted(produced - reset)
        if missing_reset:
            errors.append("skin variables not cleared by resetSkin(): " + ", ".join(missing_reset))

    actual_images = sum(1 for path in ASSETS_PATH.glob("*/*.webp") if path.is_file())
    declared_images = catalog.get("counts", {}).get("skinFiles")
    if declared_images != actual_images:
        errors.append(f"counts.skinFiles={declared_images}, actual files={actual_images}")

    if errors:
        for error in errors:
            print(f"ERROR: {error}")
        raise SystemExit(1)

    print("Theme catalog validation passed.")
    print(f"  described skin IDs: {len(known)}")
    print(f"  local skin IDs: {len(set().union(*(set(v) for v in groups.values())))}")
    print(f"  local WebP files: {actual_images}")
    for group, values in groups.items():
        print(f"  {group}: {len(values)} registered images")
    print("  embedded Android WebView registry: synchronized")


if __name__ == "__main__":
    main()
