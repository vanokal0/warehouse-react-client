#!/usr/bin/env bash
# Read-only post-deployment smoke checks for the Railway TEST frontend.
# Usage: web-smoke-test.sh <web-url> <backend-api-url> <expected-commit-sha>
# Waits until the site serves the expected commit (version.json), then checks static hosting, SPA fallback,
# that the bundle was built with the TEST API URL, and browser-equivalent CORS calls to the TEST backend.
# Only GET/OPTIONS requests plus one deliberately invalid login (authentication only, nothing is written).
set -euo pipefail

web="${1:?usage: web-smoke-test.sh <web-url> <backend-api-url> <expected-sha>}"; web="${web%/}"
api="${2:?missing backend api url}"; api="${api%/}"
expected_sha="${3:?missing expected commit sha}"
READY_TIMEOUT_SECONDS="${READY_TIMEOUT_SECONDS:-600}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failures=0
summary=()

record() { # name request code ok
  if [ "$4" = "ok" ]; then
    echo "PASS $1: $2 -> $3"; summary+=("| $1 | \`$2\` | $3 | ✅ |")
  else
    echo "::error::Smoke check '$1' failed: $2 -> HTTP $3"; summary+=("| $1 | \`$2\` | $3 | ❌ |")
    failures=$((failures + 1))
  fi
}

# curl wrapper: writes body and headers, prints the HTTP status (000 on network error)
req() { # out method url [curl args...]
  local out="$1" method="$2" url="$3"; shift 3
  curl -sS --max-time 30 -X "$method" -o "$out" -D "$out.h" -w '%{http_code}' "$@" "$url" 2>/dev/null || echo 000
}
header() { { grep -i "^$2:" "$1.h" || true; } | tail -n1 | cut -d' ' -f2- | tr -d '\r'; }

# 1. Wait until Railway serves the build of the expected commit.
echo "Waiting for $web/version.json to report $expected_sha ..."
deadline=$((SECONDS + READY_TIMEOUT_SECONDS))
while :; do
  code=$(req "$tmp/version.json" GET "$web/version.json?ts=$SECONDS" -H 'Cache-Control: no-cache')
  served=$(jq -r '.commit // empty' "$tmp/version.json" 2>/dev/null || true)
  [ "$code" = "200" ] && [ "$served" = "$expected_sha" ] && break
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::$web did not serve commit $expected_sha within ${READY_TIMEOUT_SECONDS}s (HTTP $code, serving '${served:-?}')"
    exit 1
  fi
  sleep 10
done
record "deployed commit" "GET /version.json" "$code" ok

# 2. Static hosting: index.html and SPA fallback for client-side routes (direct URL / refresh).
for path in / /login /warehouse/MA343/map /orders; do
  code=$(req "$tmp/page.html" GET "$web$path")
  ok=no
  [ "$code" = "200" ] && grep -q '<div id="root">' "$tmp/page.html" \
    && [ "$(header "$tmp/page.html" content-type | cut -d';' -f1)" = "text/html" ] && ok=ok
  record "page $path" "GET $path" "$code" "$ok"
done
code=$(req "$tmp/missing" GET "$web/assets/does-not-exist.js")
record "missing asset is 404 (no SPA fallback)" "GET /assets/does-not-exist.js" "$code" "$([ "$code" = 404 ] && echo ok || echo no)"

# 3. Main bundle: cached immutably and built with the real TEST backend URL, never the CI placeholder.
bundle=$(grep -o '/assets/index-[A-Za-z0-9_-]*\.js' "$tmp/page.html" | head -n1 || true)
code=$(req "$tmp/bundle.js" GET "$web${bundle:-/assets/missing-index.js}")
ok=no
[ "$code" = "200" ] && grep -q 'immutable' <<<"$(header "$tmp/bundle.js" cache-control)" \
  && grep -qF "$api" "$tmp/bundle.js" && ! grep -q 'ci-placeholder.invalid' "$tmp/bundle.js" && ok=ok
record "bundle uses TEST API URL" "GET ${bundle:-<not found>}" "$code" "$ok"

# 4. Backend calls exactly as the browser makes them from the TEST origin (CORS).
cors_check() { # name method path jq-filter expected-code [curl args...]
  local name="$1" method="$2" path="$3" filter="$4" want="$5"; shift 5
  local out="$tmp/api.json" code acao ok=no
  code=$(req "$out" "$method" "$api$path" -H "Origin: $web" "$@")
  acao=$(header "$out" access-control-allow-origin)
  if [ "$code" = "$want" ] && [ "$acao" = "$web" ]; then
    if [ -z "$filter" ] || jq -e "$filter" "$out" >/dev/null 2>&1; then ok=ok; fi
  fi
  [ "$ok" = ok ] || { echo "Allow-Origin: '${acao}'"; head -c 300 "$out" 2>/dev/null || true; echo; }
  record "$name" "$method /api$path" "$code" "$ok"
}
cors_check "CORS preflight" OPTIONS /warehouses "" 200 -H 'Access-Control-Request-Method: GET'
cors_check "warehouses (MA343)" GET /warehouses 'type == "array" and any(.[]; .number == "MA343")' 200
cors_check "MA343 floorplan" GET /warehouses/MA343/floorplan \
  '.warehouseNumber == "MA343" and (.rooms | length) > 0 and (.shelves | length) > 0' 200
cors_check "SpotTasks MA343" GET '/spot-tasks?warehouseNumber=MA343' 'type == "array" and length > 0' 200
cors_check "CORS preflight (JSON login)" OPTIONS /auth/login "" 200 \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type'
cors_check "login endpoint rejects bad credentials" POST /auth/login "" 401 \
  -H 'Content-Type: application/json' --data '{"username":"smoke-check-invalid","password":"invalid"}'

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Smoke checks: $web"
    echo "| Check | Request | HTTP | Result |"
    echo "|---|---|---|---|"
    printf '%s\n' "${summary[@]}"
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures smoke check(s) failed"
  exit 1
fi
echo "All smoke checks passed."



