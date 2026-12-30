#!/usr/bin/env python3
"""Inspect auth flow embedded in the exact screenshots APK."""
from pathlib import Path
import hashlib, zipfile

apk = Path("release/Tayna-mysley-0.95-screenshots.apk")
if not apk.is_file():
    raise SystemExit(f"APK not found: {apk}")
out = Path("build/screenshots-apk-auth-inspection.md")
with zipfile.ZipFile(apk) as z:
    bad = z.testzip()
    if bad:
        raise SystemExit(f"Corrupt APK entry: {bad}")
    names = set(z.namelist())
    report = [
        "# Installed APK auth inspection",
        "",
        f"- APK: {apk.name}",
        f"- Size: {apk.stat().st_size} bytes",
        f"- SHA-256: {hashlib.sha256(apk.read_bytes()).hexdigest()}",
        f"- ZIP entries: {len(names)}",
        "",
    ]
    for entry in ("assets/js/app.js", "assets/js/api.js", "assets/index.html"):
        report += [f"## {entry}", ""]
        if entry not in names:
            report += ["MISSING", ""]
            continue
        data = z.read(entry)
        report += [f"- Bytes: {len(data)}", f"- SHA-256: {hashlib.sha256(data).hexdigest()}", ""]
        lines = data.decode("utf-8", "replace").splitlines()
        needles = ("async function enterApp", "async function showHome", "API.mode",
                   "API.me", "m.noauth", "u && u.id", "navResetBase(\"auth\")",
                   "function resolveBase", "getApiBase", "VEDA_API_BASE",
                   "DEFAULT_BASE", "function lockGate")
        hits = [(i+1, line[:500]) for i, line in enumerate(lines)
                if any(n in line for n in needles)]
        report += [f"Matching lines: {len(hits)}", ""]
        report += [f"- L{n}: `{line}`" for n, line in hits[:120]]
        report.append("")
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(report) + "\n", encoding="utf-8")
    print(f"Report written: {out}")

# Workflow trigger: run inspection after workflow registration.
