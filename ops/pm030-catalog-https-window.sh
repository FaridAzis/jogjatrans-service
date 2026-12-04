#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 3 ]]; then
  echo 'Usage: bash ops/pm030-catalog-https-window.sh capture|prepare|initial|after-replay APPROVAL_OR_MANIFEST EVIDENCE_DIR' >&2
  exit 2
fi

phase=$1
input=$(realpath -e -- "$2")
output=$(realpath -m -- "$3")
ops=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)

[[ "$phase" == capture || "$phase" == prepare || "$phase" == initial || "$phase" == after-replay ]]
[[ "${PM030_CATALOG_INBOX_APPROVED:-}" == true ]]

# Use the same UTC window for authenticated reads and durable receipt queries.
mapfile -t window < <(node --input-type=module - "$input" <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {scope,startUtc,endUtc}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const start=Date.parse(startUtc),end=Date.parse(endUtc),now=Date.now();
assert.equal(scope,'INTERNAL_CATALOG_SYNTHETIC_HTTPS');
assert.ok([startUtc,endUtc].every(value=>typeof value==='string'&&value.endsWith('Z')));
assert.ok(start<=now&&now<end&&end-start<=7200000,'An approved live catalog window is required');
console.log(startUtc);
console.log(endUtc);
JS
)
[[ ${#window[@]} -eq 2 ]]

case "$phase" in
  capture)
    mkdir -- "$output"
    node "$ops/pm030-sync-inbox-observer.mjs" --capture-catalog-start "$output/fixture-approval.json" "$input"
    ;;
  prepare)
    mkdir -- "$output"
    node "$ops/pm030-sync-inbox-observer.mjs" --prepare-catalog-fixtures "$output/fixtures.json" "$input"
    ;;
  initial)
    [[ "${PM030_CATALOG_READONLY_APPROVED:-}" == true ]]
    mkdir -- "$output"
    cp -- "$input" "$output/fixtures.json"
    cd -- "$output"
    PM030_CATALOG_START_UTC="${window[0]}" PM030_CATALOG_END_UTC="${window[1]}" \
      node "$ops/pm030-catalog-event-readonly.mjs" --live fixtures.json
    node "$ops/pm030-sync-inbox-observer.mjs" --catalog-fixtures first-inbox.json fixtures.json
    ;;
  after-replay)
    [[ "${PM030_CATALOG_REPLAY_OBSERVED:-}" == true ]]
    cd -- "$output"
    cmp -s -- "$input" fixtures.json
    [[ -f pm030-catalog-peer-get-redacted.json && -f first-inbox.json ]]
    [[ ! -e replay-inbox.json && ! -e final.json ]]
    node "$ops/pm030-sync-inbox-observer.mjs" --catalog-fixtures replay-inbox.json fixtures.json
    report=$(mktemp -- .catalog-evidence.XXXXXX)
    trap 'rm -f -- "$report"' EXIT
    node "$ops/pm030-catalog-staging-evidence.mjs" fixtures.json pm030-catalog-peer-get-redacted.json \
      first-inbox.json replay-inbox.json > "$report"
    mv -- "$report" final.json
    ;;
esac
