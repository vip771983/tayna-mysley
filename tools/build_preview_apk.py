#!/usr/bin/env python3
"""Patch the original APK's WebView assets without rebuilding unavailable Java sources.

This is a QA preview build. Android native code, manifest, resources and DEX are retained
from the checked-in 0.95 APK; only the complete assets/ tree is replaced.
"""
from __future__ import annotations

import hashlib
import sys
import zipfile
from pathlib import Path

from patch_native_file_chooser import patch_dex

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "release" / "Tayna-mysley-0.95.apk"
ASSETS = ROOT / "apk-unpacked" / "assets"
OUTPUT = ROOT / "build" / "unsigned-preview.apk"


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(1)


def main() -> None:
    if not SOURCE.is_file():
        fail(f"Base APK not found: {SOURCE}")
    if not ASSETS.is_dir() or not (ASSETS / "index.html").is_file():
        fail(f"WebView assets are incomplete: {ASSETS}")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)

    asset_files = sorted(p for p in ASSETS.rglob("*") if p.is_file())
    if not asset_files:
        fail("No WebView assets found")

    with zipfile.ZipFile(SOURCE, "r") as original:
        bad = original.testzip()
        if bad:
            fail(f"Base APK ZIP integrity error at {bad}")
        original_assets = [n for n in original.namelist() if n.startswith("assets/")]
        if not original_assets:
            fail("Base APK has no assets/ directory")
        retained = [
            info for info in original.infolist()
            if not info.filename.startswith("assets/")
            and not info.filename.upper().startswith("META-INF/")
        ]
        if "classes.dex" not in original.namelist():
            fail("Base APK has no classes.dex")
        with zipfile.ZipFile(OUTPUT, "w") as rebuilt:
            for info in retained:
                payload = original.read(info.filename)
                if info.filename == "classes.dex":
                    payload, patch_info = patch_dex(payload)
                    print(
                        "Native chooser DEX patch: "
                        f"{patch_info['old_string']} -> {patch_info['new_string']} "
                        f"at code unit {patch_info['code_unit']}"
                    )
                rebuilt.writestr(info, payload)
            for path in asset_files:
                relative = path.relative_to(ASSETS).as_posix()
                arcname = "assets/" + relative
                rebuilt.write(path, arcname)

    with zipfile.ZipFile(OUTPUT, "r") as result:
        bad = result.testzip()
        if bad:
            fail(f"Patched APK ZIP integrity error at {bad}")
        names = set(result.namelist())
        required = {
            "assets/index.html",
            "assets/content/configs.js",
            "assets/content/skins/dark/sapphire_night_art.svg",
            "assets/js/content-engine.js",
            "assets/css/style.css",
            "assets/css/content.css",
        }
        missing = sorted(required - names)
        if missing:
            fail("Missing expected patched assets: " + ", ".join(missing))
        manifest = result.read("AndroidManifest.xml")
        if not manifest:
            fail("AndroidManifest.xml is empty")
        with zipfile.ZipFile(SOURCE, "r") as base:
            expected_dex, patch_info = patch_dex(base.read("classes.dex"))
        if patch_info["new_string"] != "application/json":
            fail("Native chooser DEX patch did not select application/json")
        if patch_info["uri_result_new_method"] != "String.valueOf(Object)":
            fail("Native chooser DEX patch did not preserve the original content URI")
        if expected_dex != result.read("classes.dex"):
            fail("Built APK classes.dex differs from the verified scoped patch")
        digest = hashlib.sha256(OUTPUT.read_bytes()).hexdigest()
        print(f"Patched APK: {OUTPUT}")
        print(f"Assets replaced: {len(asset_files)}")
        print(f"APK bytes: {OUTPUT.stat().st_size}")
        print(f"Unsigned SHA-256: {digest}")


if __name__ == "__main__":
    main()
