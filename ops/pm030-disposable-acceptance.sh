#!/usr/bin/env bash
set -euo pipefail

mode=${1:?Pass e1 or e6}
STAY=${2:?Pass Stay source directory}
TRANS=${3:?Pass Trans source directory}
WISATA=${4:?Pass Wisata source directory}
BUILD=${5:?Pass reviewed Worker build directory}
STAY="$(realpath "$STAY")"
TRANS="$(realpath "$TRANS")"
WISATA="$(realpath "$WISATA")"
BUILD="$(realpath "$BUILD")"
OPS="$(cd "$(dirname "$0")" && pwd)"
PYTHON_BIN=${PYTHON_BIN:-python3}
test -z "${TURSO_DATABASE_URL:-}${TURSO_AUTH_TOKEN:-}${VERCEL:-}${CLOUDFLARE_API_TOKEN:-}${VERCEL_TOKEN:-}"
# Wisata's local durability policy disallows SQLite under the system temp directory.
state=$(mktemp -d "$PWD/.pm030-disposable.XXXXXX")
pids=()
stay_state=
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
  rm -rf -- "$state"
  if [[ -n "$stay_state" ]]; then rm -rf -- "$stay_state"; fi
}
trap cleanup EXIT

wait_for_provider() {
  local port=$1 log=$2
  for ((i=0; i<30; i++)); do
    if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/api/v1/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  tail -20 "$log" >&2
  return 1
}

start_wisata() {
  local port=$1 token_map=$2
  (
    cd "$WISATA"
    export DB_PATH="$state/wisata-provider.sqlite" INTEROP_DURABLE_STORAGE=true INTEROP_CANCEL_ENABLED=true
    export PARTNER_KEYS="$token_map" INTEROP_OFFER_SIGNING_KEY=local-only-signing-key-012345678901234
    export SECRET_KEY=local-only-flask-secret-012345678901234 ADMIN_PASSWORD="" WEBHOOK_SECRET=""
    exec "$PYTHON_BIN" -m flask --app app run --host 127.0.0.1 --port "$port"
  ) > "$state/wisata.log" 2>&1 &
  pids+=("$!")
  wait_for_provider "$port" "$state/wisata.log"
}

case "$mode" in
  e1)
    export QA_TOKEN=local-saga-fixture-only-wisata-1234567890
    export QA_OTHER=local-saga-fixture-only-hotel-1234567890
    export QA_EVENT=local-e1-reader-hotel-1234567890
    export QA_EVENT_WISATA_READER=local-e1-reader-wisata-1234567890
    export QA_EVENT_WISATA_TRANSPORT=local-e1-reader-transport-1234567890
    node "$OPS/pm030-e1-local-providers.mjs" "$STAY" "$TRANS" "$BUILD" > "$state/workers.log" 2>&1 &
    pids+=("$!")
    wait_for_provider 8781 "$state/workers.log"
    wait_for_provider 8782 "$state/workers.log"
    start_wisata 8783 "hotel:$QA_OTHER"
    stay_state=$(mktemp -d)
    (cd "$STAY" && HOTEL_QA_DB="$stay_state/stay-origin.sqlite" node "$WISATA/ops/verify_actual_hotel_origin.mjs" --e1-only)
    (cd "$WISATA" && DB_PATH="$state/wisata-origin.sqlite" "$PYTHON_BIN" -m ops.verify_actual_locked_providers --e1-only)
    ;;
  e6)
    start_wisata 8791 "transport:local-only-e6-partner-token-1234567890"
    node "$OPS/pm030-trans-e6-local.mjs" "$BUILD" "$TRANS"
    (cd "$STAY" && node --test --test-name-pattern='E6:|automatic hotel recovery|automatic recovery' test/lodging-provider.test.mjs)
    (cd "$WISATA" && "$PYTHON_BIN" -m unittest test_addons.AddonCheckout.test_e6_scheduled_recovery_retries_after_peer_outage test_addons.TestScheduledBasketRecovery -v)
    ;;
  *)
    printf 'Unknown acceptance mode %s\n' "$mode" >&2
    exit 2
    ;;
esac
