#!/usr/bin/env bash
# Read-only check that a local keystore alias contains the expected release certificate.
# keytool prompts for the password interactively; the password is never placed in argv.
set -euo pipefail

EXPECTED="DA:98:1C:E7:95:34:8F:22:25:DF:A0:A4:12:F8:DC:24:3B:21:80:44:EB:01:9A:DF:0E:A5:6B:BA:44:2D:85:CB"
KEYSTORE="${1:-}"
ALIAS="${2:-}"

if [[ -z "$KEYSTORE" || -z "$ALIAS" || ! -f "$KEYSTORE" ]]; then
  echo "Usage: $0 /secure/path/release.jks KEY_ALIAS" >&2
  exit 2
fi
command -v keytool >/dev/null 2>&1 || { echo "keytool is required." >&2; exit 2; }

# keytool reads the password from its own prompt because no -storepass/-keypass is supplied.
DETAILS="$(keytool -list -v -keystore "$KEYSTORE" -alias "$ALIAS" 2>&1)" || {
  echo "Could not read the selected keystore alias. No signing was attempted." >&2
  exit 3
}
ACTUAL="$(printf '%s\n' "$DETAILS" | sed -nE 's/^[[:space:]]*SHA256:[[:space:]]*([[:xdigit:]:]+).*$/\1/p' | head -n 1 | tr '[:lower:]' '[:upper:]')"
if [[ -z "$ACTUAL" ]]; then
  echo "No SHA-256 certificate fingerprint was found. No signing was attempted." >&2
  exit 4
fi
if [[ "$ACTUAL" != "$EXPECTED" ]]; then
  echo "STOP: selected keystore alias does not match server-fix2 signing certificate." >&2
  echo "Expected: $EXPECTED" >&2
  echo "Found:    $ACTUAL" >&2
  exit 5
fi

echo "KEYSTORE PREFLIGHT PASS"
echo "Alias certificate matches the server-fix2 signer fingerprint."
echo "This was a read-only check; no APK was signed and no device was modified."
