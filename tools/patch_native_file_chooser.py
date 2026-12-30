#!/usr/bin/env python3
"""Apply a narrowly scoped JSON MIME fix to the legacy WebView chooser DEX."""
from __future__ import annotations

import hashlib
import struct
import zlib

TARGET_CLASS = "Lcom/myslei/diary/MainActivity$2;"
TARGET_METHOD = "onShowFileChooser"
MAIN_CLASS = "Lcom/myslei/diary/MainActivity;"
RESULT_METHOD = "onActivityResult"


def _uleb(data: bytes | bytearray, pos: int) -> tuple[int, int]:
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


def _read_string(data: bytes | bytearray, pos: int) -> str:
    _, pos = _uleb(data, pos)
    result = []
    while True:
        byte = data[pos]
        pos += 1
        if byte == 0:
            return "".join(result)
        if byte < 0x80:
            result.append(chr(byte))
        elif byte & 0xE0 == 0xC0:
            second = data[pos]
            pos += 1
            result.append(chr(((byte & 0x1F) << 6) | (second & 0x3F)))
        elif byte & 0xF0 == 0xE0:
            second, third = data[pos], data[pos + 1]
            pos += 2
            result.append(chr(((byte & 0x0F) << 12) | ((second & 0x3F) << 6) | (third & 0x3F)))
        else:
            raise ValueError("unsupported MUTF-8 sequence")


def patch_dex(original: bytes) -> tuple[bytes, dict[str, int | str]]:
    dex = bytearray(original)
    if dex[:4] != b"dex\n":
        raise ValueError("invalid DEX magic")

    string_size, string_off = struct.unpack_from("<II", dex, 56)
    type_size, type_off = struct.unpack_from("<II", dex, 64)
    method_size, method_off = struct.unpack_from("<II", dex, 88)
    class_size, class_off = struct.unpack_from("<II", dex, 96)

    strings = [
        _read_string(dex, struct.unpack_from("<I", dex, string_off + 4 * i)[0])
        for i in range(string_size)
    ]
    type_indexes = [
        struct.unpack_from("<I", dex, type_off + 4 * i)[0]
        for i in range(type_size)
    ]
    descriptors = [strings[index] for index in type_indexes]
    methods = []
    for i in range(method_size):
        class_idx, proto_idx, name_idx = struct.unpack_from("<HHI", dex, method_off + 8 * i)
        methods.append((class_idx, proto_idx, strings[name_idx]))

    try:
        target_class_idx = descriptors.index(TARGET_CLASS)
        target_method_idx = next(
            i for i, method in enumerate(methods)
            if method[0] == target_class_idx and method[2] == TARGET_METHOD
        )
        json_string_idx = strings.index("application/json")
    except (ValueError, StopIteration) as exc:
        raise ValueError("target method or application/json DEX string is missing") from exc
    if json_string_idx > 0xFFFF:
        raise ValueError("application/json string index does not fit const-string")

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
            value, pos = _uleb(dex, pos)
            counts.append(value)
        static_fields, instance_fields, direct_methods, virtual_methods = counts
        for _ in range(static_fields + instance_fields):
            _, pos = _uleb(dex, pos)
            _, pos = _uleb(dex, pos)
        for method_count in (direct_methods, virtual_methods):
            method_idx = 0
            for _ in range(method_count):
                diff, pos = _uleb(dex, pos)
                _, pos = _uleb(dex, pos)
                current_code_off, pos = _uleb(dex, pos)
                method_idx += diff
                if method_idx == target_method_idx:
                    code_off = current_code_off
        break
    if not code_off:
        raise ValueError("target method code_item was not found")

    _, _, _, _, _, insns_size = struct.unpack_from("<HHHHII", dex, code_off)
    insns_off = code_off + 16
    words = list(struct.unpack_from("<" + "H" * insns_size, dex, insns_off))
    fixed_widths = {
        0x00: 1, 0x01: 1, 0x02: 2, 0x03: 3, 0x04: 1, 0x05: 2, 0x06: 3,
        0x07: 1, 0x08: 2, 0x09: 3, 0x0A: 1, 0x0B: 1, 0x0C: 1, 0x0D: 1,
        0x0E: 1, 0x0F: 1, 0x10: 1, 0x11: 1, 0x12: 1, 0x13: 2, 0x14: 3,
        0x15: 2, 0x16: 2, 0x17: 3, 0x18: 5, 0x19: 2, 0x1A: 2, 0x1B: 3,
        0x1C: 2, 0x1D: 1, 0x1E: 1, 0x1F: 2, 0x20: 2, 0x21: 1, 0x22: 2,
        0x23: 2, 0x24: 3, 0x25: 3, 0x26: 3, 0x27: 1, 0x28: 1, 0x29: 2,
        0x2A: 3, 0x2B: 3, 0x2C: 3,
    }

    matches = []
    i = 0
    while i < len(words):
        opcode = words[i] & 0xFF
        if opcode == 0x1A:  # const-string
            string_idx = words[i + 1]
            next_opcode = words[i + 2] & 0xFF if i + 2 < len(words) else -1
            if next_opcode in (0x6E, 0x6F, 0x70, 0x71, 0x72, 0x74, 0x75, 0x76, 0x77, 0x78):
                method_ref = words[i + 3]
                if method_ref >= method_size:
                    raise ValueError("invalid method reference in target method")
                owner_idx, _, name = methods[method_ref]
                if (
                    descriptors[owner_idx] == "Landroid/content/Intent;"
                    and name == "setType"
                    and strings[string_idx] == "image/*"
                ):
                    matches.append((i, string_idx))
            i += 2
            continue
        if opcode == 0x1B:
            i += 3
        elif opcode in fixed_widths:
            i += fixed_widths[opcode]
        elif 0x2D <= opcode <= 0x3D or 0x44 <= opcode <= 0x6D:
            i += 2
        elif 0x6E <= opcode <= 0x72 or 0x74 <= opcode <= 0x78:
            i += 3
        elif 0x7B <= opcode <= 0x8F or 0xB0 <= opcode <= 0xCF:
            i += 1
        elif 0x90 <= opcode <= 0xAF or 0xD0 <= opcode <= 0xE2:
            i += 2
        else:
            raise ValueError(f"unknown DEX opcode 0x{opcode:02x} at code unit {i}")

    if len(matches) != 1:
        raise ValueError(f"expected exactly one targeted image/* setType site; found {len(matches)}")

    code_unit, old_string_idx = matches[0]
    struct.pack_into("<H", dex, insns_off + 2 * (code_unit + 1), json_string_idx)

    # Keep the original content:// URI for the WebView file input.
    # The legacy requestCode 1001 branch decodes every file as a Bitmap,
    # so JSON produces null and never reaches the JavaScript change handler.
    main_class_idx = descriptors.index(MAIN_CLASS)
    result_method_idx = next(i for i, method in enumerate(methods)
        if method[0] == main_class_idx and method[2] == RESULT_METHOD)
    proto_size, proto_off = struct.unpack_from("<II", dex, 72)
    value_of_candidates = []
    for method_idx, method in enumerate(methods):
        if descriptors[method[0]] != "Ljava/lang/String;" or method[2] != "valueOf":
            continue
        proto_idx = method[1]
        if proto_idx >= proto_size:
            raise ValueError("String.valueOf has an invalid prototype index")
        _, return_type_idx, parameters_off = struct.unpack_from(
            "<III", dex, proto_off + 12 * proto_idx
        )
        if descriptors[return_type_idx] != "Ljava/lang/String;" or not parameters_off:
            continue
        parameter_count = struct.unpack_from("<I", dex, parameters_off)[0]
        parameter_types = [
            descriptors[struct.unpack_from("<H", dex, parameters_off + 4 + 2 * i)[0]]
            for i in range(parameter_count)
        ]
        if parameter_types == ["Ljava/lang/Object;"]:
            value_of_candidates.append(method_idx)
    if len(value_of_candidates) != 1:
        raise ValueError(
            "expected exactly one String.valueOf(Object) -> String method; found "
            + str(len(value_of_candidates))
        )
    string_value_of_idx = value_of_candidates[0]

    result_code_off = 0
    for class_i in range(class_size):
        class_idx, _, _, _, _, _, class_data_off, _ = struct.unpack_from("<8I", dex, class_off + 32 * class_i)
        if class_idx != main_class_idx:
            continue
        pos = class_data_off
        counts = []
        for _ in range(4):
            value, pos = _uleb(dex, pos)
            counts.append(value)
        static_fields, instance_fields, direct_methods, virtual_methods = counts
        for _ in range(static_fields + instance_fields):
            _, pos = _uleb(dex, pos)
            _, pos = _uleb(dex, pos)
        for method_count in (direct_methods, virtual_methods):
            method_idx = 0
            for _ in range(method_count):
                diff, pos = _uleb(dex, pos)
                _, pos = _uleb(dex, pos)
                current_code_off, pos = _uleb(dex, pos)
                method_idx += diff
                if method_idx == result_method_idx:
                    result_code_off = current_code_off
        break
    if not result_code_off:
        raise ValueError("MainActivity.onActivityResult code_item was not found")

    _, _, _, _, _, result_insns_size = struct.unpack_from("<HHHHII", dex, result_code_off)
    result_insns_off = result_code_off + 16
    result_words = list(struct.unpack_from("<" + "H" * result_insns_size, dex, result_insns_off))
    uri_conversion_sites = []
    for i in range(result_insns_size - 2):
        if (result_words[i] & 0xFF) != 0x13 or result_words[i + 1] != 1001:
            continue
        for j in range(i + 2, min(i + 40, result_insns_size - 2)):
            opcode = result_words[j] & 0xFF
            if opcode not in (0x6E, 0x6F, 0x70, 0x71, 0x72):
                continue
            method_ref = result_words[j + 1]
            if method_ref >= method_size:
                raise ValueError("invalid invoke method reference in requestCode 1001 branch")
            owner_idx, _, name = methods[method_ref]
            if descriptors[owner_idx] == MAIN_CLASS and name == "readImageAsDataUrl":
                uri_conversion_sites.append(j)
    if len(uri_conversion_sites) != 1:
        raise ValueError("expected exactly one image-decoder call in requestCode 1001 branch; found " + str(len(uri_conversion_sites)))

    result_code_unit = uri_conversion_sites[0]
    original_invoke = result_words[result_code_unit]
    if (original_invoke & 0xFF) != 0x70:
        raise ValueError("requestCode 1001 URI conversion is not invoke-virtual")
    # String.valueOf(Object) preserves the content:// URI via Uri.toString().
    # invoke-virtual {receiver, uri} -> invoke-static {uri}; 35c register list
    # is encoded in the first and third code units.
    invoke_count = (original_invoke >> 12) & 0x0F
    if invoke_count != 2:
        raise ValueError("expected receiver + Uri in the original invoke-virtual register list")
    invoke_registers = result_words[result_code_unit + 2]
    uri_register = (invoke_registers >> 4) & 0x0F
    static_invoke_first = (original_invoke & 0xFF00) | 0x71
    static_invoke_first = (static_invoke_first & 0x0FFF) | (1 << 12)
    struct.pack_into("<H", dex, result_insns_off + 2 * result_code_unit, static_invoke_first)
    struct.pack_into("<H", dex, result_insns_off + 2 * (result_code_unit + 1), string_value_of_idx)
    struct.pack_into("<H", dex, result_insns_off + 2 * (result_code_unit + 2), uri_register)

    # Re-read the instruction words to guard the exact static-call contract.
    patched_invoke = struct.unpack_from(
        "<HHH", dex, result_insns_off + 2 * result_code_unit
    )
    if (patched_invoke[0] & 0xFF) != 0x71:
        raise ValueError("URI conversion rewrite did not produce invoke-static")
    if ((patched_invoke[0] >> 12) & 0x0F) != 1:
        raise ValueError("URI conversion rewrite must pass exactly one argument")
    if patched_invoke[1] != string_value_of_idx or patched_invoke[2] != uri_register:
        raise ValueError("URI conversion rewrite did not preserve the selected Uri register")

    # DEX SHA-1 signature must be updated before the Adler-32 checksum.
    dex[12:32] = hashlib.sha1(dex[32:]).digest()
    struct.pack_into("<I", dex, 8, zlib.adler32(dex[12:]) & 0xFFFFFFFF)

    if dex[12:32] != hashlib.sha1(dex[32:]).digest():
        raise ValueError("DEX SHA-1 signature verification failed")
    if struct.unpack_from("<I", dex, 8)[0] != (zlib.adler32(dex[12:]) & 0xFFFFFFFF):
        raise ValueError("DEX Adler-32 checksum verification failed")

    return bytes(dex), {
        "old_string": strings[old_string_idx],
        "new_string": strings[json_string_idx],
        "code_unit": code_unit,
        "string_index": json_string_idx,
        "uri_result_code_unit": result_code_unit,
        "uri_result_new_method": "String.valueOf(Object)",
    }
