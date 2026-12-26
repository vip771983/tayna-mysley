#!/usr/bin/env python3
"""Read-only audit of screenshot-control mechanisms in the exact release APK."""
from __future__ import annotations

import hashlib
import os
import struct
import zipfile
from pathlib import Path

from patch_native_file_chooser import _read_string, _uleb

ROOT = Path(__file__).resolve().parents[1]
TARGET = Path(os.environ.get("SCREENSHOT_AUDIT_APK", ROOT / "release" / "Tayna-mysley-0.95-screenshots.apk"))
BASE = ROOT / "release" / "Tayna-mysley-0.95.apk"
UNPACKED = ROOT / "apk-unpacked" / "classes.dex"
FLAG = 0x2000

WIDTHS = {
    0x00:1,0x01:1,0x02:2,0x03:3,0x04:1,0x05:2,0x06:3,0x07:1,0x08:2,0x09:3,
    0x0A:1,0x0B:1,0x0C:1,0x0D:1,0x0E:1,0x0F:1,0x10:1,0x11:1,0x12:1,
    0x13:2,0x14:3,0x15:2,0x16:2,0x17:3,0x18:5,0x19:2,0x1A:2,0x1B:3,
    0x1C:2,0x1D:1,0x1E:1,0x1F:2,0x20:2,0x21:1,0x22:2,0x23:2,0x24:3,
    0x25:3,0x26:3,0x27:1,0x28:1,0x29:2,0x2A:3,0x2B:3,0x2C:3,
}

def parse(dex: bytes):
    if dex[:4] != b"dex\n":
        raise ValueError("Invalid DEX header")
    ss, so = struct.unpack_from("<II", dex, 56)
    ts, to = struct.unpack_from("<II", dex, 64)
    ps, po = struct.unpack_from("<II", dex, 72)
    ms, mo = struct.unpack_from("<II", dex, 88)
    cs, co = struct.unpack_from("<II", dex, 96)
    strings = [_read_string(dex, struct.unpack_from("<I", dex, so + 4*i)[0]) for i in range(ss)]
    types = [strings[struct.unpack_from("<I", dex, to + 4*i)[0]] for i in range(ts)]
    methods = []
    for i in range(ms):
        ci, pi, ni = struct.unpack_from("<HHI", dex, mo + 8*i)
        methods.append((types[ci], strings[ni], pi))
    protos = []
    for i in range(ps):
        shorty, ret, params = struct.unpack_from("<III", dex, po + 12*i)
        args = []
        if params:
            n = struct.unpack_from("<I", dex, params)[0]
            args = [types[struct.unpack_from("<H", dex, params + 4 + 2*j)[0]] for j in range(n)]
        protos.append((types[ret], args))
    class_rows = []
    for i in range(cs):
        row = struct.unpack_from("<8I", dex, co + 32*i)
        class_idx, access, super_idx, interfaces, source, annotations, data_off, static_values = row
        class_rows.append((types[class_idx], access, types[super_idx] if super_idx != 0xffffffff else "", data_off))
    return strings, types, methods, protos, class_rows

def class_method_codes(dex, methods, class_rows):
    cs, co = struct.unpack_from("<II", dex, 96)
    for i in range(cs):
        class_idx, access, super_idx, interfaces, source, annotations, data_off, static_values = struct.unpack_from("<8I", dex, co + 32*i)
        if not data_off:
            continue
        pos = data_off
        counts = []
        for _ in range(4):
            n, pos = _uleb(dex, pos); counts.append(n)
        sf, inf, dm, vm = counts
        for _ in range(sf + inf):
            _, pos = _uleb(dex, pos); _, pos = _uleb(dex, pos)
        for count in (dm, vm):
            idx = 0
            for _ in range(count):
                diff, pos = _uleb(dex, pos)
                _, pos = _uleb(dex, pos)
                code, pos = _uleb(dex, pos)
                idx += diff
                if code:
                    yield idx, code

def inspect(dex):
    strings, types, methods, protos, classes = parse(dex)
    method_to_class = {}
    class_map = {name: (access, parent) for name, access, parent, _ in classes}
    activities = [(n,p) for n,(a,p) in class_map.items()
                  if p in ("Landroid/app/Activity;", "Landroidx/appcompat/app/AppCompatActivity;",
                           "Landroidx/activity/ComponentActivity;")
                  or p.endswith("/Activity;")]
    findings = []
    for idx, code in class_method_codes(dex, methods, classes):
        owner, name, proto_idx = methods[idx]
        registers, ins, outs, tries, debug, size = struct.unpack_from("<HHHHII", dex, code)
        off = code + 16
        words = struct.unpack_from("<" + "H"*size, dex, off)
        if owner == "Lcom/myslei/diary/MainActivity;" and name == "onCreate":
            print(f"ONCREATE_REGISTERS={registers} INS={ins} OUTS={outs} CODE_UNITS={size}")
            for start in range(0, size, 8):
                chunk = words[start:start+8]
                print("ONCREATE_WORDS " + str(start) + ": " + " ".join(f"{w:04x}" for w in chunk))
        calls, constants, window_flag_args, const_by_reg = [], [], [], {}
        if owner in ("Lcom/myslei/diary/MainActivity;", "Lcom/myslei/diary/MainActivity$VedaBridge;"):
            print(f"CLASS_METHOD owner={owner} name={name} proto={protos[proto_idx]}")
        i = 0
        while i < size:
            word = words[i]; op = word & 0xff
            if op in (0x6e,0x6f,0x70,0x71,0x72,0x74,0x75,0x76,0x77,0x78):
                ref = words[i+1]
                if ref < len(methods):
                    call_owner, call_name, pi = methods[ref]
                    calls.append((call_owner, call_name))
                    if owner == "Lcom/myslei/diary/MainActivity;" and name == "onCreate":
                        print(f"ONCREATE_INVOKE code_unit={i} target={call_owner}->{call_name} proto={protos[pi]} word=0x{word:04x} regs_word=0x{words[i+2]:04x}")
                    if call_owner == "Landroid/view/Window;" and call_name in ("addFlags", "clearFlags", "setFlags"):
                        count = (word >> 12) & 0x0f
                        rw = words[i+2]
                        regs = [rw & 0x0f, (rw >> 4) & 0x0f, (rw >> 8) & 0x0f,
                                (rw >> 12) & 0x0f, (word >> 8) & 0x0f][:count]
                        window_flag_args.append((call_name, regs[1:], [const_by_reg.get(r) for r in regs[1:]]))
                i += 3; continue
            if op == 0x12:
                value = (word >> 12) & 0x0f
                if value & 0x08: value -= 0x10
                reg = (word >> 8) & 0x0f
                constants.append((i, value, "const/4", reg)); const_by_reg[reg] = value
                i += 1; continue
            if op == 0x13:
                value = struct.unpack("<h", struct.pack("<H", words[i+1]))[0]
                reg = (word >> 8) & 0x0f
                constants.append((i, value, "const/16", reg)); const_by_reg[reg] = value
                i += 2; continue
            if op == 0x14:
                value = struct.unpack("<i", struct.pack("<I", words[i+1] | (words[i+2] << 16)))[0]
                reg = (word >> 8) & 0x0f
                constants.append((i, value, "const", reg)); const_by_reg[reg] = value
                i += 3; continue
            if op == 0x15:
                value = struct.unpack("<h", struct.pack("<H", words[i+1]))[0] << 16
                reg = (word >> 8) & 0x0f
                constants.append((i, value, "const/high16", reg)); const_by_reg[reg] = value
                i += 2; continue
            if op == 0x1a:
                i += 2; continue
            if op == 0x1b:
                i += 3; continue
            if op in WIDTHS:
                i += WIDTHS[op]; continue
            if 0x2d <= op <= 0x3d or 0x44 <= op <= 0x6d:
                i += 2; continue
            if 0x7b <= op <= 0x8f or 0xb0 <= op <= 0xcf:
                i += 1; continue
            if 0x90 <= op <= 0xaf or 0xd0 <= op <= 0xe2:
                i += 2; continue
            raise ValueError(f"Unknown opcode 0x{op:02x} in {owner}->{name} at {i}")
        relevant = [(o,n) for o,n in calls if
                    o in ("Landroid/view/Window;", "Landroid/app/Activity;",
                          "Landroid/content/Context;", "Landroid/content/SharedPreferences;",
                          "Landroid/content/SharedPreferences$Editor;")
                    or any(k in o+n for k in ("Window", "SharedPreferences", "FLAG_SECURE"))]
        window_calls = [(o, n) for o, n in calls if o == "Landroid/view/Window;"]
        if relevant or any(v == FLAG for _, v, _, _ in constants):
            findings.append((owner, name, relevant, window_calls, constants, window_flag_args))
    secure_strings = [s for s in strings if "FLAG_SECURE" in s or "screenshot" in s.lower() or "screen_capture" in s.lower()]
    return activities, secure_strings, findings

def main():
    if not TARGET.is_file():
        raise SystemExit(f"APK not found: {TARGET}")
    with zipfile.ZipFile(TARGET) as z:
        bad = z.testzip()
        if bad: raise SystemExit(f"Corrupt APK entry: {bad}")
        dex = z.read("classes.dex")
    print(f"TARGET_APK={TARGET.name}")
    print(f"APK_SHA256={hashlib.sha256(TARGET.read_bytes()).hexdigest()}")
    print(f"DEX_SHA256={hashlib.sha256(dex).hexdigest()}")
    for label, path in (("BASE", BASE), ("UNPACKED", UNPACKED)):
        if label == "BASE" and path.is_file():
            with zipfile.ZipFile(path) as z: other = z.read("classes.dex")
        elif path.is_file(): other = path.read_bytes()
        else: continue
        print(f"{label}_DEX_SHA256={hashlib.sha256(other).hexdigest()}")
        print(f"{label}_DEX_MATCH={other == dex}")
    activities, secure_strings, findings = inspect(dex)
    print(f"ACTIVITY_CLASSES={len(activities)}")
    for n,p in activities: print(f"ACTIVITY {n} extends {p}")
    print(f"SECURITY_STRINGS={secure_strings}")
    print(f"RELEVANT_METHODS={len(findings)}")
    for owner,name,calls,window_calls,constants,window_flag_args in findings:
        print(f"METHOD {owner}->{name}")
        for o,n in calls: print(f"  INVOKE {o}->{n}")
        if window_calls:
            for pos,val,kind,reg in constants:
                print(f"  {kind} code_unit={pos} v{reg}={val} (0x{val & 0xffffffff:08x})")
            for method_name,regs,values in window_flag_args:
                print(f"  WINDOW_{method_name.upper()} args={regs} values={values}")
    print("READ_ONLY_AUDIT_COMPLETE")

if __name__ == "__main__":
    main()
