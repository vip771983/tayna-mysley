#!/usr/bin/env python3
"""Compare the three checked-in APK variants without modifying them."""
from pathlib import Path
import hashlib, zipfile

ROOT = Path(__file__).resolve().parents[1]
FILES = [
    ROOT / "release/Tayna-mysley-0.95.apk",
    ROOT / "release/Tayna-mysley-0.95-server-fix.apk",
    ROOT / "release/Tayna-mysley-0.95-server-fix2.apk",
]
OUT = ROOT / "build/apk-comparison.md"
KEY = ["AndroidManifest.xml", "classes.dex", "assets/index.html",
       "assets/js/app.js", "assets/js/api.js", "assets/js/db.js"]

def digest(data):
    return hashlib.sha256(data).hexdigest()

def main():
    report = ["# APK comparison report", ""]
    zips = {}
    for path in FILES:
        if not path.is_file():
            raise SystemExit(f"Missing APK: {path}")
        zips[path.name] = zipfile.ZipFile(path)
        bad = zips[path.name].testzip()
        if bad:
            raise SystemExit(f"Corrupt ZIP {path.name}: {bad}")
        report += [f"## {path.name}", f"- Size: {path.stat().st_size} bytes",
                   f"- Entries: {len(zips[path.name].namelist())}", ""]
    base = FILES[0].name
    names = [p.name for p in FILES]
    report += ["## Key component hashes", "",
               "| Entry | " + " | ".join(names) + " |",
               "|---|" + "|".join(["---"] * len(names)) + "|"]
    for entry in KEY:
        vals = []
        for name in names:
            try: vals.append(digest(zips[name].read(entry))[:16])
            except KeyError: vals.append("MISSING")
        report.append("| " + entry + " | " + " | ".join(vals) + " |")
    report += ["", "## Changed ZIP entries versus base", ""]
    base_map = {n: digest(zips[base].read(n)) for n in zips[base].namelist()}
    for name in names[1:]:
        other_map = {n: digest(zips[name].read(n)) for n in zips[name].namelist()}
        changed = sorted(k for k in set(base_map) | set(other_map)
                         if base_map.get(k) != other_map.get(k))
        report += [f"### {name}", f"Changed/added/removed entries: {len(changed)}"]
        report += [f"- {x}" for x in changed[:250]] or ["- None"]
        if len(changed) > 250: report.append(f"- ... {len(changed)-250} more")
        report.append("")
    report += ["## Auth-related source excerpts", ""]
    needles = ("auth", "login", "password", "token", "session", "noauth",
               "screen-auth", "lockGate", "enterApp")
    for name in names:
        report += [f"### {name}"]
        for entry in ("assets/js/app.js", "assets/js/api.js", "assets/index.html"):
            try: data = zips[name].read(entry).decode("utf-8", "replace")
            except KeyError:
                report.append(f"- {entry}: missing"); continue
            hits = [(i+1, line.strip()[:300]) for i,line in enumerate(data.splitlines())
                    if any(n.lower() in line.lower() for n in needles)]
            report.append(f"#### {entry} ({len(hits)} matching lines)")
            report += [f"- L{line}: `{txt}`" for line,txt in hits[:80]]
        report.append("")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text("\n".join(report) + "\n", encoding="utf-8")
    print(f"Report written: {OUT}")
    for z in zips.values(): z.close()

if __name__ == "__main__":
    main()
