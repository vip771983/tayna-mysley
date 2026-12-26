#!/usr/bin/env python3
"""Audit the base APK's WebView file chooser without modifying its DEX."""
from __future__ import annotations

import struct
import sys
import zipfile
from pathlib import Path

APK = Path(__file__).resolve().parents[1] / "release" / "Tayna-mysley-0.95.apk"
TARGET_CLASS = "Lcom/myslei/diary/MainActivity$2;"
TARGET_METHOD = "onShowFileChooser"


def uleb(data: bytes, pos: int) -> tuple[int, int]:
    value = shift = 0
    while True:
        if pos >= len(data):
            raise ValueError("truncated ULEB128")
        byte = data[pos]
        pos += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, pos
        shift += 7
        if shift > 35:
            raise ValueError("invalid ULEB128")


def read_string(data: bytes, pos: int) -> str:
    _, pos = uleb(data, pos)  # UTF-16 length
    out = []
    while True:
        byte = data[pos]
        pos += 1
        if byte == 0:
            return "".join(out)
        if byte < 0x80:
            out.append(chr(byte))
        elif byte & 0xE0 == 0xC0:
            second = data[pos]
            pos += 1
            out.append(chr(((byte & 0x1F) << 6) | (second & 0x3F)))
        elif byte & 0xF0 == 0xE0:
            second, third = data[pos], data[pos + 1]
            pos += 2
            out.append(chr(((byte & 0x0F) << 12) | ((second & 0x3F) << 6) | (third & 0x3F)))
        else:
            raise ValueError("unsupported MUTF-8 sequence")


def audit(dex: bytes) -> list[str]:
    if dex[:4] != b"dex\n":
        raise ValueError("classes.dex has an invalid magic header")
    string_size, string_off = struct.unpack_from("<II", dex, 56)
    type_size, type_off = struct.unpack_from("<II", dex, 64)
    method_size, method_off = struct.unpack_from("<II", dex, 88)
    class_size, class_off = struct.unpack_from("<II", dex, 96)

    strings = []
    for index in range(string_size):
        offset = struct.unpack_from("<I", dex, string_off + 4 * index)[0]
        strings.append(read_string(dex, offset))
    types = [struct.unpack_from("<I", dex, type_off + 4 * i)[0] for i in range(type_size)]
    descriptors = [strings[i] for i in types]
    methods = []
    for index in range(method_size):
        class_idx, proto_idx, name_idx = struct.unpack_from("<HHI", dex, method_off + 8 * index)
        methods.append((class_idx, proto_idx, strings[name_idx]))

    target_class_idx = descriptors.index(TARGET_CLASS)
    target_method_idx = next(
        i for i, (class_idx, _, name) in enumerate(methods)
        if class_idx == target_class_idx and name == TARGET_METHOD
    )

    code_off = 0
    for i in range(class_size):
        class_idx, _, _, _, _, _, class_data_off, _ = struct.unpack_from(
            "<8I", dex, class_off + 32 * i
        )
        if class_idx != target_class_idx:
            continue
        pos = class_data_off
        counts = []
        for _ in range(4):
            value, pos = uleb(dex, pos)
            counts.append(value)
        static_fields, instance_fields, direct_methods, virtual_methods = counts
        for _ in range(static_fields + instance_fields):
            _, pos = uleb(dex, pos)
            _, pos = uleb(dex, pos)
        for method_count in (direct_methods, virtual_methods):
            method_idx = 0
            for _ in range(method_count):
                diff, pos = uleb(dex, pos)
                _, pos = uleb(dex, pos)
                current_code_off, pos = uleb(dex, pos)
                method_idx += diff
                if method_idx == target_method_idx:
                    code_off = current_code_off
        break
    if not code_off:
        raise ValueError("target method code_item was not found")

    registers, ins, outs, tries, debug_off, insns_size = struct.unpack_from(
        "<HHHHII", dex, code_off
    )
    insns_off = code_off + 16
    words = struct.unpack_from("<" + "H" * insns_size, dex, insns_off)
    literals = []
    invokes = []
    i = 0
    while i < len(words):
        word = words[i]
        opcode = word & 0xFF
        if opcode == 0x1A:  # const-string
            string_idx = words[i + 1]
            literals.append(strings[string_idx])
            i += 2
        elif opcode == 0x1B:  # const-string/jumbo
            string_idx = words[i + 1] | (words[i + 2] << 16)
            literals.append(strings[string_idx])
            i += 3
        elif opcode in (0x6E, 0x6F, 0x70, 0x71, 0x72, 0x74, 0x75, 0x76, 0x77, 0x78):
            method_ref = words[i + 1]
            if method_ref >= method_size:
                raise ValueError(f"invalid method reference {method_ref} at code unit {i}")
            owner_idx, _, name = methods[method_ref]
            invokes.append((descriptors[owner_idx], name))
            i += 3
        else:
            # Skip non-string, non-invoke instructions by their DEX format width.
            widths = {
                0x00: 1, 0x01: 1, 0x02: 2, 0x03: 3, 0x04: 1, 0x05: 2, 0x06: 3,
                0x07: 1, 0x08: 2, 0x09: 3, 0x0A: 1, 0x0B: 1, 0x0C: 1, 0x0D: 1,
                0x0E: 1, 0x0F: 1, 0x10: 1, 0x11: 1, 0x12: 1, 0x13: 2, 0x14: 3,
                0x15: 2, 0x16: 2, 0x17: 3, 0x18: 5, 0x19: 2, 0x1C: 2, 0x1D: 1,
                0x1E: 1, 0x1F: 2, 0x20: 2, 0x21: 1, 0x22: 2, 0x23: 2, 0x24: 3,
                0x25: 3, 0x26: 3, 0x27: 1, 0x28: 1, 0x29: 2, 0x2A: 3, 0x2B: 3,
                0x2C: 3,
            }
            if opcode in widths:
                i += widths[opcode]
            elif 0x2D <= opcode <= 0x3D:
                i += 2
            elif 0x44 <= opcode <= 0x6D:
                i += 2
            elif 0x6E <= opcode <= 0x72 or 0x74 <= opcode <= 0x78:
                i += 3
            elif 0x7B <= opcode <= 0x8F:
                i += 1
            elif 0x90 <= opcode <= 0xAF:
                i += 2
            elif 0xB0 <= opcode <= 0xCF:
                i += 1
            elif 0xD0 <= opcode <= 0xE2:
                i += 2
            else:
                raise ValueError(f"unknown opcode 0x{opcode:02x} at code unit {i}")

    if "android.intent.action.GET_CONTENT" not in literals:
        raise ValueError("GET_CONTENT intent literal not found in target method")
    if "image/*" not in literals:
        raise ValueError("hardcoded image/* literal not found in target method")
    if "Выбрать фото" not in literals:
        raise ValueError("photo-only chooser title not found in target method")
    if ("Landroid/content/Intent;", "setType") not in invokes:
        raise ValueError("Intent.setType call not found in target method")
    if ("Landroid/webkit/WebChromeClient$FileChooserParams;", "getAcceptTypes") in invokes:
        raise ValueError("getAcceptTypes is present; chooser behavior needs manual review")
    return literals, invokes


def main() -> None:
    with zipfile.ZipFile(APK) as archive:
        dex = archive.read("classes.dex")
    literals, invokes = audit(dex)
    print(f"APK: {APK.name}")
    print(f"Class/method: {TARGET_CLASS}->{TARGET_METHOD}")
    print("Observed string constants:")
    for value in literals:
        print(f"  {value}")
    print("Observed method calls:")
    for owner, name in invokes:
        print(f"  {owner}->{name}")
    print("CONFIRMED: this method calls Intent.setType with hardcoded image/*.")
    print("CONFIRMED: no FileChooserParams.getAcceptTypes() invoke exists in this method.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
