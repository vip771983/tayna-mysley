#!/usr/bin/env bash
# Read-only preflight: compares the installed app signer with a candidate APK.
# It never installs, uninstalls, clears data, or changes app settings.
set -euo pipefail

PACKAGE="com.myslei.diary"
EXPECTED_CERT="DA981CE795348F2225DFA0A412F8DC243B218044EB019ADF0EA56BBA442D85CB"
CANDIDATE="${1:-}"

if [[ -z "$CANDIDATE" || ! -f "$CANDIDATE" ]]; then
  echo "Usage: $0 /path/to/signed-candidate.apk" >&2
  exit 2
fi
for tool in adb apksigner zipalign aapt; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing required tool: $tool" >&2; exit 2; }
done

adb get-state >/dev/null
REMOTE_APK="$(adb shell pm path "$PACKAGE" | tr -d '\r' | sed -n 's/^package://p' | head -n 1)"
if [[ -z "$REMOTE_APK" ]]; then
  echo "Installed package $PACKAGE was not found on the connected device." >&2
  exit 3
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
adb pull "$REMOTE_APK" "$TMP/installed-base.apk" >/dev/null

cert_sha256() {
  local output
  output="$(apksigner verify --verbose --print-certs "$1")"
  printf '%s\n' "$output" | sed -nE 's/.*certificate SHA-256 digest: ([[:xdigit:]]+).*/\1/p' | head -n 1 | tr '[:lower:]' '[:upper:]'
}

INSTALLED_CERT="$(cert_sha256 "$TMP/installed-base.apk")"
CANDIDATE_CERT="$(cert_sha256 "$CANDIDATE")"
if [[ -z "$INSTALLED_CERT" || -z "$CANDIDATE_CERT" ]]; then
  echo "Could not read the APK signer certificate. No installation was attempted." >&2
  exit 4
fi

INSTALLED_PACKAGE="$(aapt dump badging "$TMP/installed-base.apk" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -n 1)"
CANDIDATE_PACKAGE="$(aapt dump badging "$CANDIDATE" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -n 1)"
if [[ "$INSTALLED_PACKAGE" != "$PACKAGE" || "$CANDIDATE_PACKAGE" != "$PACKAGE" ]]; then
  echo "Package ID mismatch. Installed='$INSTALLED_PACKAGE', candidate='$CANDIDATE_PACKAGE'." >&2
  exit 5
fi

zipalign -c -v 4 "$CANDIDATE" >/dev/null
if [[ "$INSTALLED_CERT" != "$EXPECTED_CERT" ]]; then
  echo "STOP: installed app signer is not the documented server-fix2 certificate." >&2
  echo "No installation was attempted." >&2
  exit 6
fi
if [[ "$CANDIDATE_CERT" != "$EXPECTED_CERT" || "$CANDIDATE_CERT" != "$INSTALLED_CERT" ]]; then
  echo "STOP: candidate signer does not match the installed app." >&2
  echo "No installation was attempted." >&2
  exit 7
fi

echo "PREFLIGHT PASS"
echo "Package: $PACKAGE"
echo "Installed and candidate SHA-256 signer fingerprints match."
echo "APK signature verified; ZIP alignment verified."
echo "READ-ONLY CHECK ONLY: no install/update command was executed."
