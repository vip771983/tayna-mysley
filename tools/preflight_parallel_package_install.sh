#!/usr/bin/env bash
# Read-only preflight for installing the parallel package beside the original app.
# Never installs, uninstalls, clears data, or modifies either app.
set -euo pipefail

OLD_PACKAGE="com.myslei.diary"
NEW_PACKAGE="com.myslei.diary.parallel"
CANDIDATE="\${1:-}"
EXPECTED_CERT="\${2:-}"

if [[ -z "$CANDIDATE" || ! -f "$CANDIDATE" || -z "$EXPECTED_CERT" ]]; then
  echo "Usage: $0 /path/to/signed-parallel.apk EXPECTED_CERT_SHA256" >&2
  exit 2
fi
for tool in adb apksigner zipalign aapt; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing required tool: $tool" >&2; exit 2; }
done

normalize() { printf '%s' "$1" | tr -d ':' | tr '[:lower:]' '[:upper:]'; }
EXPECTED_CERT="$(normalize "$EXPECTED_CERT")"
if [[ ! "$EXPECTED_CERT" =~ ^[[:xdigit:]]{64}$ ]]; then
  echo "Expected SHA-256 fingerprint must contain 64 hexadecimal characters." >&2
  exit 2
fi

adb get-state >/dev/null
OLD_PATH="$(adb shell pm path "$OLD_PACKAGE" | tr -d '\r' | sed -n 's/^package://p' | head -n 1)"
if [[ -z "$OLD_PATH" ]]; then
  echo "STOP: original package $OLD_PACKAGE is not installed; refusing parallel migration preflight." >&2
  exit 3
fi

CANDIDATE_PACKAGE="$(aapt dump badging "$CANDIDATE" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -n 1)"
if [[ "$CANDIDATE_PACKAGE" != "$NEW_PACKAGE" ]]; then
  echo "STOP: candidate package is '$CANDIDATE_PACKAGE', expected '$NEW_PACKAGE'." >&2
  exit 4
fi

SIGNATURE="$(apksigner verify --verbose --print-certs "$CANDIDATE")"
CANDIDATE_CERT="$(printf '%s\n' "$SIGNATURE" | sed -nE 's/.*certificate SHA-256 digest: ([[:xdigit:]]+).*/\1/p' | head -n 1 | tr '[:lower:]' '[:upper:]')"
if [[ -z "$CANDIDATE_CERT" || "$CANDIDATE_CERT" != "$EXPECTED_CERT" ]]; then
  echo "STOP: candidate signer does not match the retained new release key fingerprint." >&2
  exit 5
fi
zipalign -c -v 4 "$CANDIDATE" >/dev/null

NEW_PATH="$(adb shell pm path "$NEW_PACKAGE" | tr -d '\r' | sed -n 's/^package://p' | head -n 1)"
if [[ -n "$NEW_PATH" ]]; then
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  adb pull "$NEW_PATH" "$TMP/installed-parallel.apk" >/dev/null
  INSTALLED_CERT="$(apksigner verify --verbose --print-certs "$TMP/installed-parallel.apk" | sed -nE 's/.*certificate SHA-256 digest: ([[:xdigit:]]+).*/\1/p' | head -n 1 | tr '[:lower:]' '[:upper:]')"
  if [[ "$INSTALLED_CERT" != "$CANDIDATE_CERT" ]]; then
    echo "STOP: a parallel app is already installed but uses a different signer." >&2
    exit 6
  fi
fi

echo "PREFLIGHT PASS"
echo "Original package is still installed: $OLD_PACKAGE"
echo "Candidate package: $NEW_PACKAGE"
echo "Candidate signature and alignment verified."
if [[ -n "$NEW_PATH" ]]; then
  echo "Existing parallel package signer matches; update would target only the parallel app."
else
  echo "Parallel package is not yet installed; first install would be separate from the original app."
fi
echo "READ-ONLY ONLY: no install, uninstall, data clear, or app-data modification was performed."
