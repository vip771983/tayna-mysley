#!/usr/bin/env python3
"""Validate the bundled Veda theme catalog and its Android WebView registry."""
from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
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
    # A noCover theme must still have deliberate artwork for its visual header.
    for item in described:
        if item.get("noCover"):
            skin_id = item.get("skinId", "")
            artwork = list(ASSETS_PATH.glob(f"*/{skin_id}_art.svg"))
            if not artwork:
                errors.append(f"noCover theme {skin_id} has no matching SVG artwork")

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
            svg_fallbacks = {
                "lavender_dawn": ASSETS_PATH / "light" / "lavender_dawn_art.svg",
                "art_deco_city": ASSETS_PATH / "dark" / "art_deco_city_art.svg",
            }
            svg_image = svg_fallbacks.get(skin_id)
            if not image.is_file() and not (svg_image and svg_image.is_file()):
                errors.append(f"catalog image is missing: {image.relative_to(ROOT)} (and no SVG fallback)")

    tiles = catalog.get("base", {}).get("skinTiles", {})
    for group, values in tiles.items():
        for skin_id in values:
            image = ASSETS_PATH / group / f"{skin_id}_tile.webp"
            if not image.is_file():
                errors.append(f"catalog tile is missing: {image.relative_to(ROOT)}")

    if embedded.get("catalog") != catalog:
        errors.append("configs.js embedded catalog differs from catalog.json")
    if embedded.get("configs", {}).get("config_skin") != skins_config:
        errors.append("configs.js embedded config_skin differs from config_skin.json")

    engine_path = ROOT / "apk-unpacked/assets/js/content-engine.js"
    try:
        engine_source = engine_path.read_text(encoding="utf-8")
    except OSError as exc:
        errors.append(f"cannot read theme engine: {exc}")
        engine_source = ""

    # Check that the WCAG contrast implementation is present and complete.
    contrast_match = re.search(
        r"function contrastText\(hex,[\s\S]*?\n\}",
        engine_source,
    )
    if not contrast_match:
        errors.append("cannot locate contrastText()")
    else:
        contrast_source = contrast_match.group(0)
        for required in ("Math.max(bg, lum)", "Math.min(bg, lum)", "0.04045"):
            if required not in contrast_source:
                errors.append(f"contrastText() is missing expected WCAG logic: {required}")

    # Theme previews must use the full theme palette, not only the two primary colors.
    preview_match = re.search(
        r"function setSkinVars\(node, p\)\s*\{([\s\S]*?)\n\s*\}",
        engine_source,
    )
    if not preview_match:
        errors.append("cannot locate setSkinVars() preview palette map")
    else:
        preview_source = preview_match.group(1)
        for required in (
            "--skin-dialog", "--skin-accent-alt", "--skin-accent-alt-2",
            "--skin-card-line", "--skin-vip", "--skin-vip-end",
        ):
            if required not in preview_source:
                errors.append(f"theme preview is missing palette variable: {required}")

    css_root = ROOT / "apk-unpacked/assets/css"
    content_css_path = css_root / "content.css"
    try:
        preview_css = content_css_path.read_text(encoding="utf-8")
        for required in (
            "var(--skin-accent-alt", "var(--skin-accent-alt-2",
            "var(--skin-card-line", "var(--skin-vip",
        ):
            if required not in preview_css:
                errors.append(f"theme preview CSS does not consume palette variable: {required}")
    except OSError as exc:
        errors.append(f"cannot read {content_css_path.relative_to(ROOT)}: {exc}")

    # Every CSS variable written by skinVars() must be cleared by resetSkin().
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


    # Validate that the six authored SVG assets are wired into every intended
    # surface and that relative CSS URLs resolve inside the bundled APK.
    artwork_surfaces = {
        "sapphire_night": ("dark/sapphire_night_art.svg", ("content.css", "style.css")),
        "autumn": ("light/autumn_art.svg", ("content.css", "style.css")),
        "aurora": ("dark/aurora_art.svg", ("content.css", "style.css")),
        "moon": ("dark/moon_art.svg", ("content.css", "style.css")),
        "fairy": ("dark/fairy_art.svg", ("content.css", "style.css")),
        "ginkgo": ("light/ginkgo_art.svg", ("content.css", "style.css")),
        # feed artwork is routed by content-engine and styled in content.css;
        # style.css now uses the dedicated menu/calendar/editor compositions.
        "lavender_dawn": ("light/lavender_dawn_art.svg", ("content.css",)),
        "art_deco_city": ("dark/art_deco_city_art.svg", ("content.css",)),
    }
    for skin_id, (asset_rel, css_files) in artwork_surfaces.items():
        asset_path = ASSETS_PATH / asset_rel
        if not asset_path.is_file():
            errors.append(f"artwork asset is missing: {asset_path.relative_to(ROOT)}")
            continue
        try:
            ET.parse(asset_path)
        except ET.ParseError as exc:
            errors.append(f"artwork SVG is malformed ({asset_path.relative_to(ROOT)}): {exc}")
        for css_name in css_files:
            css_path = css_root / css_name
            try:
                css_source = css_path.read_text(encoding="utf-8")
            except OSError as exc:
                errors.append(f"cannot read {css_path.relative_to(ROOT)}: {exc}")
                continue
            if asset_path.name not in css_source or skin_id not in css_source:
                errors.append(f"{skin_id} artwork is not wired into {css_path.relative_to(ROOT)}")
            for url in re.findall(r"url\(\s*['\"]?([^'\")]+\.svg)['\"]?\s*\)", css_source):
                resolved = (css_path.parent / url).resolve()
                if not resolved.is_file():
                    errors.append(f"CSS artwork URL is unresolved in {css_path.relative_to(ROOT)}: {url}")

    # The feed cover follows the approved 16:9 composition; keep this
    # invariant explicit so a future SVG edit cannot silently change its crop.
    lavender_main = ASSETS_PATH / "light" / "lavender_dawn_art.svg"
    try:
        svg_root = ET.parse(lavender_main).getroot()
        view_box = svg_root.attrib.get("viewBox", "").replace(",", " ").split()
        if len(view_box) != 4:
            errors.append("lavender_dawn main artwork must declare a four-value viewBox")
        else:
            _, _, art_width, art_height = (float(value) for value in view_box)
            if art_width <= 0 or art_height <= 0:
                errors.append("lavender_dawn main artwork viewBox dimensions must be positive")
            elif abs((art_width / art_height) - (16 / 9)) > 0.001:
                errors.append(
                    "lavender_dawn main artwork must use 16:9 viewBox; "
                    f"found {art_width:g}:{art_height:g}"
                )
    except (ET.ParseError, OSError, ValueError) as exc:
        errors.append(f"cannot validate lavender_dawn main artwork viewBox: {exc}")

    style_path = css_root / "style.css"
    try:
        style_source = style_path.read_text(encoding="utf-8")
        for selector in (".calendar-wrap::before", ".editor-shell::before"):
            if selector not in style_source:
                errors.append(f"calendar/editor artwork selector is missing: {selector}")
        # Both authored themes must have distinct, valid calendar/editor assets.
        for skin_id, folder in (("lavender_dawn", "light"), ("art_deco_city", "dark")):
            for surface, suffix in (("calendar-wrap", "calendar"), ("editor-shell", "editor")):
                asset_name = skin_id + "_" + suffix + ".svg"
                asset_path = ASSETS_PATH / folder / asset_name
                if not asset_path.is_file():
                    errors.append(skin_id + " " + surface + " artwork is missing: " + str(asset_path.relative_to(ROOT)))
                    continue
                try:
                    ET.parse(asset_path)
                except ET.ParseError as exc:
                    errors.append(skin_id + " " + surface + " SVG is malformed: " + str(exc))
                if asset_name not in style_source or ('data-content-skin="' + skin_id + '"') not in style_source:
                    errors.append(skin_id + " " + surface + " artwork is not wired into style.css")
            menu_name = skin_id + "_menu.svg"
            if menu_name not in engine_source:
                errors.append(skin_id + " menu artwork is not routed by content-engine.js")
            if skin_id == "art_deco_city" and (menu_name not in style_source or ('data-content-skin="' + skin_id + '"') not in style_source):
                errors.append(skin_id + " menu artwork is not wired into style.css")
    except OSError as exc:
        errors.append(f"cannot read {style_path.relative_to(ROOT)}: {exc}")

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
    print("  Lavender Dawn feed art: 16:9")
    for group, values in groups.items():
        print(f"  {group}: {len(values)} registered images")
    print("  embedded Android WebView registry: synchronized")


if __name__ == "__main__":
    main()
