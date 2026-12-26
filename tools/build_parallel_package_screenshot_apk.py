#!/usr/bin/env python3
"""Build a separately installable screenshot-toggle APK without touching the old package.

The new application ID is intentionally different. The result is unsigned; the owner
must sign it with a newly generated, permanently retained release keystore.
"""
from __future__ import annotations

import hashlib
import shutil
import struct
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "release" / "Tayna-mysley-0.95-server-fix2.apk"
ASSETS = ROOT / "apk-unpacked" / "assets"
WORK = ROOT / "build" / "parallel-screenshot-apktool"
DEX_OUT = ROOT / "build" / "parallel-screenshot-classes.dex"
OUTPUT = ROOT / "build" / "unsigned-parallel-screenshot-toggle.apk"
RUNNABLE_TEMPLATE = ROOT / "tools" / "smali" / "MainActivity$ScreenshotFlagRunnable.smali"
OLD_ID = "com.myslei.diary"
NEW_ID = "com.myslei.diary.parallel"
PREFS = "veda_prefs"
PREF_KEY = "allow_screenshots"
FLAG = "0x2000"


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(1)


def run(*args: str) -> None:
    print("+", " ".join(args))
    subprocess.run(args, cwd=ROOT, check=True)


def read_len8(data: bytes, pos: int) -> tuple[int, int]:
    first = data[pos]
    pos += 1
    if first & 0x80:
        return (((first & 0x7F) << 8) | data[pos]), pos + 1
    return first, pos


def write_len8(value: int) -> bytes:
    if value < 0x80:
        return bytes([value])
    if value < 0x8000:
        return bytes([0x80 | (value >> 8), value & 0xFF])
    fail("UTF-8 string length exceeds Android string-pool limit")


def read_len16(data: bytes, pos: int) -> tuple[int, int]:
    first = struct.unpack_from("<H", data, pos)[0]
    pos += 2
    if first & 0x8000:
        second = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        return (((first & 0x7FFF) << 16) | second), pos
    return first, pos


def write_len16(value: int) -> bytes:
    if value < 0x8000:
        return struct.pack("<H", value)
    if value < 0x80000000:
        return struct.pack("<HH", 0x8000 | (value >> 16), value & 0xFFFF)
    fail("UTF-16 string length exceeds Android string-pool limit")


def decode_string_pool(chunk: bytes) -> tuple[list[str], int, int, int, int]:
    ctype, header_size, chunk_size = struct.unpack_from("<HHI", chunk, 0)
    if ctype != 0x0001 or header_size != 28 or chunk_size != len(chunk):
        fail("Unsupported Android string-pool chunk layout")
    count, style_count, flags, strings_start, styles_start = struct.unpack_from("<IIIII", chunk, 8)
    if style_count:
        fail("Manifest string pool unexpectedly contains styled strings; refusing unsafe rewrite")
    utf8 = bool(flags & 0x100)
    offsets = struct.unpack_from(f"<{count}I", chunk, header_size) if count else ()
    values: list[str] = []
    for offset in offsets:
        pos = strings_start + offset
        if utf8:
            _, pos = read_len8(chunk, pos)  # UTF-16 code-unit count
            byte_len, pos = read_len8(chunk, pos)
            raw = chunk[pos:pos + byte_len]
            if len(raw) != byte_len or chunk[pos + byte_len] != 0:
                fail("Malformed UTF-8 string pool entry")
            values.append(raw.decode("utf-8"))
        else:
            units, pos = read_len16(chunk, pos)
            byte_len = units * 2
            raw = chunk[pos:pos + byte_len]
            if len(raw) != byte_len or chunk[pos + byte_len:pos + byte_len + 2] != b"\0\0":
                fail("Malformed UTF-16 string pool entry")
            values.append(raw.decode("utf-16le"))
    return values, flags, header_size, strings_start, styles_start


def encode_string_pool(values: list[str], flags: int, header_size: int = 28) -> bytes:
    utf8 = bool(flags & 0x100)
    encoded: list[bytes] = []
    offsets: list[int] = []
    cursor = 0
    for value in values:
        offsets.append(cursor)
        if utf8:
            raw = value.encode("utf-8")
            units = len(value.encode("utf-16le")) // 2
            item = write_len8(units) + write_len8(len(raw)) + raw + b"\0"
        else:
            raw = value.encode("utf-16le")
            units = len(raw) // 2
            item = write_len16(units) + raw + b"\0\0"
        encoded.append(item)
        cursor += len(item)
    strings_blob = b"".join(encoded)
    strings_blob += b"\0" * ((-len(strings_blob)) % 4)
    strings_start = header_size + len(values) * 4
    chunk_size = strings_start + len(strings_blob)
    header = struct.pack("<HHI", 0x0001, header_size, chunk_size)
    header += struct.pack("<IIIII", len(values), 0, flags, strings_start, 0)
    offsets_blob = struct.pack(f"<{len(offsets)}I", *offsets) if offsets else b""
    return header + offsets_blob + strings_blob


def parse_manifest_contract(manifest: bytes) -> dict[str, object]:
    root_type, root_header, root_size = struct.unpack_from("<HHI", manifest, 0)
    if root_type != 0x0003 or root_header != 8 or root_size != len(manifest):
        fail("Unsupported Android binary XML root chunk")
    strings: list[str] = []
    chunks: list[tuple[int, int, int]] = []
    cursor = root_header
    while cursor < root_size:
        ctype, header_size, size = struct.unpack_from("<HHI", manifest, cursor)
        if size < header_size or cursor + size > root_size:
            fail("Invalid Android XML child chunk while parsing manifest contract")
        chunks.append((cursor, ctype, size))
        if ctype == 0x0001:
            strings, _, _, _, _ = decode_string_pool(manifest[cursor:cursor + size])
        cursor += size
    if not strings:
        fail("Manifest string pool is missing")

    package_name = None
    providers: list[dict[str, str]] = []
    components: dict[str, list[str]] = {"activity": [], "receiver": []}
    for pos, ctype, size in chunks:
        if ctype != 0x0102:  # RES_XML_START_ELEMENT_TYPE
            continue
        if size < 36:
            fail("Truncated start-element chunk in Android manifest")
        element_index = struct.unpack_from("<I", manifest, pos + 20)[0]
        if element_index >= len(strings):
            fail("Invalid manifest element string index")
        element = strings[element_index]
        attribute_start, attribute_size, attribute_count = struct.unpack_from("<HHH", manifest, pos + 24)
        if attribute_size < 20:
            fail("Unsupported Android manifest attribute layout")
        attr_pos = pos + 16 + attribute_start
        attrs: dict[str, str] = {}
        for index in range(attribute_count):
            at = attr_pos + index * attribute_size
            if at + 20 > pos + size:
                fail("Manifest attribute extends beyond its XML chunk")
            name_index = struct.unpack_from("<I", manifest, at + 4)[0]
            raw_index = struct.unpack_from("<I", manifest, at + 8)[0]
            data_type = manifest[at + 15]
            data_index = struct.unpack_from("<I", manifest, at + 16)[0]
            if name_index >= len(strings):
                fail("Invalid manifest attribute-name index")
            if raw_index != 0xFFFFFFFF:
                if raw_index >= len(strings):
                    fail("Invalid raw manifest attribute value index")
                value = strings[raw_index]
            elif data_type == 0x03:
                if data_index >= len(strings):
                    fail("Invalid typed manifest string index")
                value = strings[data_index]
            else:
                value = ""
            attrs[strings[name_index]] = value
        if element == "manifest":
            package_name = attrs.get("package")
        elif element == "provider":
            providers.append(attrs)
        elif element in components:
            if attrs.get("name"):
                components[element].append(attrs["name"])
    return {"package": package_name, "providers": providers, "components": components}


def validate_manifest_contract(manifest: bytes) -> None:
    contract = parse_manifest_contract(manifest)
    if contract["package"] != NEW_ID:
        fail(f"Manifest package attribute is not {NEW_ID}: {contract['package']}")
    providers = contract["providers"]
    if not any(p.get("authorities") == NEW_ID + ".share" and
               p.get("name") == OLD_ID + ".ShareProvider" for p in providers):
        fail("Manifest FileProvider name/authority contract is incorrect")
    components = contract["components"]
    if OLD_ID + ".MainActivity" not in components["activity"]:
        fail("MainActivity Java class was not preserved after package rename")
    if OLD_ID + ".AlarmReceiver" not in components["receiver"]:
        fail("AlarmReceiver Java class was not preserved after package rename")
    if OLD_ID + ".BootReceiver" not in components["receiver"]:
        fail("BootReceiver Java class was not preserved after package rename")


def patch_manifest_package(manifest: bytes) -> bytes:
    if len(manifest) < 8:
        fail("AndroidManifest.xml is truncated")
    root_type, root_header, root_size = struct.unpack_from("<HHI", manifest, 0)
    if root_type != 0x0003 or root_header != 8 or root_size != len(manifest):
        fail("Unsupported Android binary XML root chunk")
    chunks: list[bytes] = []
    pos = root_header
    replaced = 0
    while pos < root_size:
        if pos + 8 > root_size:
            fail("Truncated Android XML child chunk")
        ctype, header_size, size = struct.unpack_from("<HHI", manifest, pos)
        if size < header_size or pos + size > root_size:
            fail("Invalid Android XML child chunk size")
        chunk = manifest[pos:pos + size]
        if ctype == 0x0001:
            values, flags, _, _, _ = decode_string_pool(chunk)
            updated = []
            component_names = {".MainActivity", ".AlarmReceiver", ".BootReceiver", ".ShareProvider"}
            for value in values:
                new_value = value.replace(OLD_ID, NEW_ID)
                # Manifest component names are package-relative in the original APK.
                # Make them absolute so the Java class namespace stays unchanged.
                if value in component_names:
                    new_value = OLD_ID + value
                if new_value != value:
                    replaced += 1
                updated.append(new_value)
            chunk = encode_string_pool(updated, flags)
        chunks.append(chunk)
        pos += size
    if pos != root_size or not replaced:
        fail(f"Manifest package strings were not safely patched (replacements={replaced})")
    result = bytearray(manifest[:root_header] + b"".join(chunks))
    struct.pack_into("<I", result, 4, len(result))
    validate_manifest_contract(bytes(result))
    return bytes(result)


def main() -> None:
    if not SOURCE.is_file() or not ASSETS.is_dir() or not (ASSETS / "index.html").is_file():
        fail("Base APK or complete WebView assets are missing")
    if not RUNNABLE_TEMPLATE.is_file() or shutil.which("apktool") is None:
        fail("Runnable smali template or apktool is missing")

    if WORK.exists():
        shutil.rmtree(WORK)
    WORK.parent.mkdir(parents=True, exist_ok=True)
    run("apktool", "d", "-f", str(SOURCE), "-o", str(WORK))

    main_smali = WORK / "smali" / "com" / "myslei" / "diary" / "MainActivity.smali"
    bridge_smali = WORK / "smali" / "com" / "myslei" / "diary" / "MainActivity$VedaBridge.smali"
    runnable_smali = WORK / "smali" / "com" / "myslei" / "diary" / "MainActivity$ScreenshotFlagRunnable.smali"
    if not main_smali.is_file() or not bridge_smali.is_file() or runnable_smali.exists():
        fail("Unexpected native class layout; refusing to patch")

    # Reuse the already audited native screenshot-switch patch routines.
    from build_screenshot_toggle_apk import patch_main_activity, patch_bridge
    patch_main_activity(main_smali)
    patch_bridge(bridge_smali)
    provider_smali = WORK / "smali" / "com" / "myslei" / "diary" / "ShareProvider.smali"
    if not provider_smali.is_file():
        fail("ShareProvider smali class is missing")
    provider_source = provider_smali.read_text(encoding="utf-8")
    provider_refs = provider_source.count(OLD_ID + ".share")
    if provider_refs < 2:
        fail(f"Expected ShareProvider authority field and call-site; found {provider_refs}")
    provider_source = provider_source.replace(OLD_ID + ".share", NEW_ID + ".share")
    if OLD_ID + ".share" in provider_source:
        fail("Old FileProvider authority remains in ShareProvider after authority patch")
    provider_smali.write_text(provider_source, encoding="utf-8")
    runnable_smali.write_text(RUNNABLE_TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")

    sys.path.insert(0, str(ROOT / "tools"))
    from patch_native_file_chooser import patch_dex
    run("java", "-cp", "/usr/share/java/*", "org.jf.smali.Main",
        "assemble", "-o", str(DEX_OUT), str(WORK / "smali"))
    dex, chooser_info = patch_dex(DEX_OUT.read_bytes())

    with zipfile.ZipFile(SOURCE, "r") as original:
        if original.testzip():
            fail("Source APK ZIP integrity check failed")
        if "classes.dex" not in original.namelist() or "AndroidManifest.xml" not in original.namelist():
            fail("Source APK is missing manifest or DEX")
        manifest = patch_manifest_package(original.read("AndroidManifest.xml"))
        with zipfile.ZipFile(OUTPUT, "w", compression=zipfile.ZIP_DEFLATED) as final:
            for info in original.infolist():
                name = info.filename
                if name in ("classes.dex", "AndroidManifest.xml") or name.startswith("assets/") or name.upper().startswith("META-INF/"):
                    continue
                final.writestr(info, original.read(name))
            final.writestr("AndroidManifest.xml", manifest)
            for path in sorted(p for p in ASSETS.rglob("*") if p.is_file()):
                final.write(path, "assets/" + path.relative_to(ASSETS).as_posix())
            final.writestr("classes.dex", dex)

    with zipfile.ZipFile(OUTPUT, "r") as final:
        if final.testzip():
            fail("Output APK ZIP integrity check failed")
        names = set(final.namelist())
        required = {"classes.dex", "AndroidManifest.xml", "assets/index.html", "assets/js/app.js"}
        if not required.issubset(names):
            fail("Output APK is missing required entries")
        out_dex = final.read("classes.dex")
        if b"getScreenshotAllowed" not in out_dex or b"setScreenshotAllowed" not in out_dex or b"allow_screenshots" not in out_dex:
            fail("Native screenshot bridge did not survive DEX assembly")
        if (OLD_ID + ".share").encode() in out_dex:
            references = []
            for smali_file in WORK.rglob("*.smali"):
                for line_no, line in enumerate(smali_file.read_text(encoding="utf-8").splitlines(), 1):
                    if OLD_ID + ".share" in line:
                        references.append(f"{smali_file.relative_to(WORK)}:{line_no}: {line.strip()}")
            print("Old FileProvider authority DEX references:", file=sys.stderr)
            for reference in references[:40]:
                print(reference, file=sys.stderr)
            fail("Old FileProvider authority remains hardcoded in DEX")
        if NEW_ID.encode() + b".share" not in out_dex:
            fail("New FileProvider authority is missing from DEX")
        if b"com/myslei/diary" not in out_dex:
            fail("Expected native Java namespace disappeared unexpectedly")
        html = final.read("assets/index.html").decode("utf-8")
        js = final.read("assets/js/app.js").decode("utf-8")
        if "set-screenshots-allow" not in html or "getScreenshotAllowed" not in js:
            fail("Screenshot settings UI is missing")
        validate_manifest_contract(final.read("AndroidManifest.xml"))

    print(f"Unsigned parallel APK: {OUTPUT}")
    print(f"Application ID: {NEW_ID}")
    print(f"Bytes: {OUTPUT.stat().st_size}")
    print(f"SHA-256: {hashlib.sha256(OUTPUT.read_bytes()).hexdigest()}")
    print(f"Native chooser patch: {chooser_info['old_string']} -> {chooser_info['new_string']}")
    print("Original package remains separate; no device commands are run.")


def decode_manifest_strings(manifest: bytes) -> list[str]:
    root_size = struct.unpack_from("<I", manifest, 4)[0]
    cursor = struct.unpack_from("<H", manifest, 2)[0]
    found: list[str] = []
    while cursor < root_size:
        ctype, _, size = struct.unpack_from("<HHI", manifest, cursor)
        if ctype == 0x0001:
            values, _, _, _, _ = decode_string_pool(manifest[cursor:cursor + size])
            found.extend(values)
        cursor += size
    return found


if __name__ == "__main__":
    main()
