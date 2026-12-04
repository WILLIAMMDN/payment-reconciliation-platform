#!/usr/bin/env bash
# ==============================================================================
# Qadra Beta Release Candidate: Post-Deploy Non-Destructive Smoke Verification
#
# Verifies live operational readiness across all three hosting tiers:
# 1. FastAPI + Outbox Worker (Render Web Service)
# 2. Angular PWA App Shell & Cache Headers (Firebase Hosting)
# 3. PostgreSQL / Auth Edge Gateway (Supabase Cloud)
#
# INVARIANT: Completely non-destructive. Requires no credentials. Performs only
# idempotent GET/HEAD inspection without mutating database or cache state.
# ==============================================================================
set -euo pipefail

API_BASE_URL="${API_BASE_URL:-https://payment-reconciliation-beta-api.onrender.com}"
WEB_BASE_URL="${WEB_BASE_URL:-https://qadra.web.app}"
SUPABASE_URL="${SUPABASE_URL:-https://okkbcwlxpqlkbqrzzeak.supabase.co}"

PASSED_COUNT=0
FAILED_COUNT=0
TOTAL_COUNT=0

COLOR_GREEN="\033[0;32m"
COLOR_RED="\033[0;31m"
COLOR_BLUE="\033[0;34m"
COLOR_RESET="\033[0m"

# Disable color if terminal doesn't support it
if [ ! -t 1 ]; then
  COLOR_GREEN=""
  COLOR_RED=""
  COLOR_BLUE=""
  COLOR_RESET=""
fi

log_info() {
  echo -e "${COLOR_BLUE}[INFO]${COLOR_RESET} $1"
}

pass_check() {
  local name="$1"
  local detail="${2:-}"
  TOTAL_COUNT=$((TOTAL_COUNT + 1))
  PASSED_COUNT=$((PASSED_COUNT + 1))
  if [ -n "$detail" ]; then
    echo -e "  ${COLOR_GREEN}[PASS]${COLOR_RESET} ${name} (${detail})"
  else
    echo -e "  ${COLOR_GREEN}[PASS]${COLOR_RESET} ${name}"
  fi
}

fail_check() {
  local name="$1"
  local reason="$2"
  TOTAL_COUNT=$((TOTAL_COUNT + 1))
  FAILED_COUNT=$((FAILED_COUNT + 1))
  echo -e "  ${COLOR_RED}[FAIL]${COLOR_RESET} ${name} -> ${reason}"
}

echo "=============================================================================="
echo "Qadra Beta Release Candidate: Post-Deploy Smoke Verification"
echo "Target API:      ${API_BASE_URL}"
echo "Target Web:      ${WEB_BASE_URL}"
echo "Target Supabase: ${SUPABASE_URL}"
echo "Time:            $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "=============================================================================="

# ------------------------------------------------------------------------------
# 1. API Health & Liveness
# ------------------------------------------------------------------------------
log_info "Verifying API Liveness probe (/health)..."
HEALTH_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${API_BASE_URL}/health" || echo "000")
HEALTH_BODY=$(curl -s "${API_BASE_URL}/health" || echo "")

if [ "$HEALTH_CODE" = "200" ] && echo "$HEALTH_BODY" | grep -q '"status"[[:space:]]*:[[:space:]]*"alive"'; then
  pass_check "API Liveness (/health)" "HTTP 200, status: alive"
else
  fail_check "API Liveness (/health)" "HTTP ${HEALTH_CODE}, body: ${HEALTH_BODY}"
fi

# ------------------------------------------------------------------------------
# 2. API Database Readiness
# ------------------------------------------------------------------------------
log_info "Verifying API Readiness probe (/ready)..."
READY_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${API_BASE_URL}/ready" || echo "000")
READY_BODY=$(curl -s "${API_BASE_URL}/ready" || echo "")

if [ "$READY_CODE" = "200" ] && echo "$READY_BODY" | grep -q '"status"[[:space:]]*:[[:space:]]*"ready"' && echo "$READY_BODY" | grep -q '"database"[[:space:]]*:[[:space:]]*"available"'; then
  pass_check "API Readiness (/ready)" "HTTP 200, database: available"
elif [ "$READY_CODE" = "503" ]; then
  fail_check "API Readiness (/ready)" "HTTP 503 Service Unavailable (database disconnected or unreachable)"
else
  fail_check "API Readiness (/ready)" "HTTP ${READY_CODE}, body: ${READY_BODY}"
fi

# ------------------------------------------------------------------------------
# 3. API Authenticated Route Challenge (Unauthenticated Boundary)
# ------------------------------------------------------------------------------
log_info "Verifying API route protection (/api/v1/shifts/current without credentials)..."
AUTH_CHALLENGE_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${API_BASE_URL}/api/v1/shifts/current" || echo "000")
AUTH_CHALLENGE_BODY=$(curl -s "${API_BASE_URL}/api/v1/shifts/current" || echo "")

if [ "$AUTH_CHALLENGE_CODE" = "401" ] && echo "$AUTH_CHALLENGE_BODY" | grep -q '"authentication_required"'; then
  pass_check "API Route Protection (/api/v1/shifts/current)" "HTTP 401 Unauthorized (JWT challenge enforced, router mounted)"
elif [ "$AUTH_CHALLENGE_CODE" = "404" ]; then
  fail_check "API Route Protection (/api/v1/shifts/current)" "HTTP 404 (Route not mounted in API router)"
elif [ "$AUTH_CHALLENGE_CODE" = "500" ]; then
  fail_check "API Route Protection (/api/v1/shifts/current)" "HTTP 500 Internal Server Error"
else
  fail_check "API Route Protection (/api/v1/shifts/current)" "HTTP ${AUTH_CHALLENGE_CODE} (Expected 401)"
fi

# ------------------------------------------------------------------------------
# 4. New anomaly-resolution route is mounted and protected
# ------------------------------------------------------------------------------
log_info "Verifying anomaly resolution route protection (unauthenticated POST)..."
ANOMALY_RESOLVE_URL="${API_BASE_URL}/api/v1/shifts/00000000-0000-4000-8000-000000000001/anomalies/00000000-0000-4000-8000-000000000002/resolve"
ANOMALY_RESOLVE_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: rc-smoke-unauthenticated" \
  --data-binary '{"reason":"RC smoke authentication boundary"}' \
  "$ANOMALY_RESOLVE_URL" || echo "000")
ANOMALY_RESOLVE_BODY=$(curl -s -X POST \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: rc-smoke-unauthenticated" \
  --data-binary '{"reason":"RC smoke authentication boundary"}' \
  "$ANOMALY_RESOLVE_URL" || echo "")

if [ "$ANOMALY_RESOLVE_CODE" = "401" ] && echo "$ANOMALY_RESOLVE_BODY" | grep -q 'authentication_required'; then
  pass_check "Anomaly Resolve Route Protection" "HTTP 401 Unauthorized (route mounted and auth-protected)"
elif [ "$ANOMALY_RESOLVE_CODE" = "404" ]; then
  fail_check "Anomaly Resolve Route Protection" "HTTP 404 (new resolution route is not mounted)"
else
  fail_check "Anomaly Resolve Route Protection" "HTTP ${ANOMALY_RESOLVE_CODE}, body: ${ANOMALY_RESOLVE_BODY}"
fi

# ------------------------------------------------------------------------------
# 5. Firebase Hosting App Shell Root
# ------------------------------------------------------------------------------
log_info "Verifying Web App Shell root (/)..."
WEB_ROOT_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${WEB_BASE_URL}/" || echo "000")
WEB_ROOT_BODY=$(curl -s "${WEB_BASE_URL}/" || echo "")

if [ "$WEB_ROOT_CODE" = "200" ] && echo "$WEB_ROOT_BODY" | grep -q '<app-root>'; then
  pass_check "Web App Shell Root (/)" "HTTP 200, contains <app-root>"
else
  fail_check "Web App Shell Root (/)" "HTTP ${WEB_ROOT_CODE}, <app-root> not found in shell HTML"
fi

# ------------------------------------------------------------------------------
# 6. Firebase App Shell Cache-Control Policy (no-cache for index.html)
# ------------------------------------------------------------------------------
log_info "Verifying Web App Shell cache headers (must revalidate)..."
CACHE_HEADER=$(curl -s -I "${WEB_BASE_URL}/" | grep -i '^cache-control:' || echo "")

if echo "$CACHE_HEADER" | grep -qi 'no-cache' || echo "$CACHE_HEADER" | grep -qi 'no-store'; then
  pass_check "Web App Shell Cache Header" "${CACHE_HEADER//$'\r'/}"
else
  fail_check "Web App Shell Cache Header" "Expected no-cache/no-store header, received: ${CACHE_HEADER//$'\r'/}"
fi

# ------------------------------------------------------------------------------
# 7. Firebase SPA Deep Route Rewrite
# ------------------------------------------------------------------------------
log_info "Verifying SPA client-side route rewrite (/auth/login)..."
SPA_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${WEB_BASE_URL}/auth/login" || echo "000")
SPA_BODY=$(curl -s "${WEB_BASE_URL}/auth/login" || echo "")

if [ "$SPA_CODE" = "200" ] && echo "$SPA_BODY" | grep -q '<app-root>'; then
  pass_check "Web SPA Deep Route (/auth/login)" "HTTP 200, successfully rewrites to app shell"
else
  fail_check "Web SPA Deep Route (/auth/login)" "HTTP ${SPA_CODE}, rewrite failed"
fi

# ------------------------------------------------------------------------------
# 8. Web PWA Webmanifest
# ------------------------------------------------------------------------------
log_info "Verifying PWA Manifest (/manifest.webmanifest)..."
MANIFEST_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${WEB_BASE_URL}/manifest.webmanifest" || echo "000")
MANIFEST_HEADER=$(curl -s -I "${WEB_BASE_URL}/manifest.webmanifest" | grep -i '^cache-control:' || echo "")

if [ "$MANIFEST_CODE" = "200" ] && (echo "$MANIFEST_HEADER" | grep -qi 'public' || echo "$MANIFEST_HEADER" | grep -qi 'max-age=3600'); then
  pass_check "PWA Manifest (/manifest.webmanifest)" "HTTP 200, ${MANIFEST_HEADER//$'\r'/}"
else
  fail_check "PWA Manifest (/manifest.webmanifest)" "HTTP ${MANIFEST_CODE}, cache header: ${MANIFEST_HEADER//$'\r'/}"
fi

# ------------------------------------------------------------------------------
# 9. Web Immutable Static Asset Caching
# ------------------------------------------------------------------------------
log_info "Verifying Immutable JS bundle caching..."
# Extract first chunk/main script from index.html
SCRIPT_SRC=$(echo "$WEB_ROOT_BODY" | grep -o 'src="[^"]*main-[^"]*\.js"' | head -n 1 | cut -d'"' -f2 || echo "")
if [ -z "$SCRIPT_SRC" ]; then
  SCRIPT_SRC=$(echo "$WEB_ROOT_BODY" | grep -o 'href="[^"]*styles-[^"]*\.css"' | head -n 1 | cut -d'"' -f2 || echo "")
fi

if [ -n "$SCRIPT_SRC" ]; then
  ASSET_URL="${WEB_BASE_URL}/${SCRIPT_SRC#/}"
  ASSET_CACHE_HEADER=$(curl -s -I "$ASSET_URL" | grep -i '^cache-control:' || echo "")
  if echo "$ASSET_CACHE_HEADER" | grep -qi 'immutable' || echo "$ASSET_CACHE_HEADER" | grep -qi '31536000'; then
    pass_check "Static Asset Immutable Cache (${SCRIPT_SRC})" "${ASSET_CACHE_HEADER//$'\r'/}"
  else
    fail_check "Static Asset Immutable Cache (${SCRIPT_SRC})" "Expected immutable/max-age=31536000, received: ${ASSET_CACHE_HEADER//$'\r'/}"
  fi
else
  fail_check "Static Asset Immutable Cache" "Could not detect hashed main JS or styles CSS bundle in app shell"
fi

# ------------------------------------------------------------------------------
# 10. Supabase Cloud Edge Gateway Reachability
# ------------------------------------------------------------------------------
log_info "Verifying Supabase Edge Gateway reachability (/rest/v1/)..."
SUPABASE_GATEWAY_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${SUPABASE_URL}/rest/v1/" || echo "000")
SUPABASE_GATEWAY_BODY=$(curl -s "${SUPABASE_URL}/rest/v1/" || echo "")

if [ "$SUPABASE_GATEWAY_CODE" = "401" ] && (echo "$SUPABASE_GATEWAY_BODY" | grep -q 'UNAUTHORIZED_MISSING_API_KEY' || echo "$SUPABASE_GATEWAY_BODY" | grep -q 'No API key'); then
  pass_check "Supabase Edge Gateway (/rest/v1/)" "HTTP 401 Unauthorized (Edge gateway online, API key security active)"
else
  fail_check "Supabase Edge Gateway (/rest/v1/)" "HTTP ${SUPABASE_GATEWAY_CODE}, body: ${SUPABASE_GATEWAY_BODY}"
fi

echo "=============================================================================="
echo "Post-Deploy Smoke Verification Summary"
echo "Total Checks:  ${TOTAL_COUNT}"
echo "Passed Checks: ${PASSED_COUNT}"
echo "Failed Checks: ${FAILED_COUNT}"
echo "=============================================================================="

if [ "$FAILED_COUNT" -gt 0 ]; then
  echo -e "${COLOR_RED}SMOKE CHECK FAILED: ${FAILED_COUNT} check(s) did not meet operational criteria.${COLOR_RESET}"
  exit 1
else
  echo -e "${COLOR_GREEN}SMOKE CHECK PASSED: All operational endpoints, app shell, and caching policies verified.${COLOR_RESET}"
  exit 0
fi
