#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
swiftc "$ROOT_DIR/macos/DraftSpot.swift" "$ROOT_DIR/scripts/draft-spot-test.swift" -o "$OUT/test"
"$OUT/test"
swiftc "$ROOT_DIR/macos/HotKey.swift" "$ROOT_DIR/scripts/hotkey-test.swift" -o "$OUT/hotkey"
"$OUT/hotkey"
node "$ROOT_DIR/scripts/hotkey-parity-test.mjs" "$OUT/hotkey"
swiftc "$ROOT_DIR/macos/CalendarEvents.swift" "$ROOT_DIR/scripts/calendar-test.swift" -o "$OUT/calendar"
"$OUT/calendar"
swiftc "$ROOT_DIR/macos/QuietMonitor.swift" "$ROOT_DIR/scripts/quiet-test.swift" -o "$OUT/quiet"
"$OUT/quiet"
