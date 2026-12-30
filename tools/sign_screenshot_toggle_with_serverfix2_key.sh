#!/usr/bin/env bash
# Sign the existing-package screenshot-toggle APK with the original server-fix2 key.
# Run on the OpenClaw host where the private key is already stored.
set -euo pipefail
umask 077

KEYSTORE="/root/.openclaw/secrets/tayna-mysley-release.jks"
PASS_FILE="/root/.openclaw/secrets/tayna-mysley-release.pass"
ALIAS="tayna"
EXPECTED_PACKAGE="com.myslei.diary"
EXPECTED_CERT="DA981CE795348F2225DFA0A412F8DC243B218044EB019ADF0EA56BBA442D85CB"

INPUT="${1:-}"
OUTPUT="${2:-}"
if [[ -z "$INPUT" || -z "$OUTPUT" || ! -f "$INPUT" ]]; then
  echo "Usage: $0 unsigned-screenshot-toggle.apk signed-screenshot-toggle.apk" >&2
  exit 2
fi
if [[ "$INPUT" -ef "$OUTPUT" ]]; then
  echo "Input and output must be different files." >&2
  exit 2
fi
[[ -f "$KEYSTORE" ]] || { echo "Original keystore not found: $KEYSTORE" >&2; exit 3; }
[[ -f "$PASS_FILE" ]] || { echo "Password file not found: $PASS_FILE" >&2; exit 3; }
[[ "$(stat -c '%a' "$KEYSTORE")" == "600" ]] || { echo "Keystore permissions must be 600." >&2; exit 3; }
[[ "$(stat -c '%a' "$PASS_FILE")" == "600" ]] || { echo "Password-file permissions must be 600." >&2; exit 3; }

for tool in apksigner zipalign aapt; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing Android build tool: $tool" >&2; exit 4; }
done

PKG="$(aapt dump badging "$INPUT" | sed -n "s/^package: name='\\([^']*\\)'.*/\\1/p" | head -n 1)"
[[ "$PKG" == "$EXPECTED_PACKAGE" ]] || {
  echo "Package ID mismatch: expected $EXPECTED_PACKAGE, got ${PKG:-<unreadable>}." >&2
  exit 5
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ALIGNED="$TMP/aligned.apk"
zipalign -p -f 4 "$INPUT" "$ALIGNED"

# The password remains in the protected file; it is not placed in shell history or logs.
apksigner sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$ALIAS" \
  --ks-pass "file:$PASS_FILE" \
  --out "$OUTPUT" \
  "$ALIGNED"

apksigner verify --verbose --print-certs "$OUTPUT" > "$TMP/signature.txt"
ACTUAL_CERT="$(sed -nE 's/.*certificate SHA-256 digest: ([[:xdigit:]]+).*/\\1/p' "$TMP/signature.txt" | head -n 1 | tr '[:lower:]' '[:upper:]')"
[[ "$ACTUAL_CERT" == "$EXPECTED_CERT" ]] || {
  rm -f "$OUTPUT"
  echo "Signer fingerprint mismatch; candidate removed. Actual: ${ACTUAL_CERT:-<unreadable>}." >&2
  exit 6
}
zipalign -c -v 4 "$OUTPUT" >/dev/null
OUT_PKG="$(aapt dump badging "$OUTPUT" | sed -n "s/^package: name='\\([^']*\\)'.*/\\1/p" | head -n 1)"
[[ "$OUT_PKG" == "$EXPECTED_PACKAGE" ]] || { rm -f "$OUTPUT"; echo "Signed package ID changed unexpectedly." >&2; exit 7; }

echo "SIGNING VERIFIED"
echo "Package: $OUT_PKG"
echo "Alias: $ALIAS"
echo "Certificate SHA-256: $ACTUAL_CERT"
echo "APK SHA-256: $(sha256sum "$OUTPUT" | awk '{print $1}')"
echo "No installation was attempted."
