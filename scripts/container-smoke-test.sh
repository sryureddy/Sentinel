#!/usr/bin/env bash
# End-to-end check of the containerized backend: a real Gitleaks scan inside the container.
#
#   docker compose up -d --build --wait
#   scripts/container-smoke-test.sh
#
# Creates a throwaway Git repository with a synthetic AWS key under the mounted repos
# directory, creates an admin through the CLI, then registers the repository, scans it
# and checks the finding through the API. Requires bash, curl and git on the host.
set -euo pipefail

API="${API_URL:-http://localhost:8000}"
REPOS_DIR="${SENTINEL_REPOS_DIR:-./repos}"
RUN_ID="smoke-$(date +%s)"
REPO="${REPOS_DIR}/${RUN_ID}"
EMAIL="${RUN_ID}@example.com"
PASSWORD="smoke-test-password-$RANDOM$RANDOM"
# Synthetic key, assembled at runtime so this file never contains a detectable secret.
SECRET="AKIA""Z3MSJV4WWNKWW5FD"

fail() { echo "FAIL: $*" >&2; exit 1; }
field() { sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\).*/\1/p"; }
cleanup() { rm -rf "$REPO"; }
trap cleanup EXIT

echo "Waiting for $API/health"
for _ in $(seq 1 30); do
    if curl -fsS "$API/health" | grep -q '"status":"ok"'; then break; fi
    sleep 2
done
curl -fsS "$API/health" | grep -q '"status":"ok"' || fail "backend is not healthy"

echo "Creating repository $REPO"
mkdir -p "$REPO"
git -C "$REPO" init -q
printf 'AWS_ACCESS_KEY_ID=%s\n' "$SECRET" > "$REPO/.env"
git -C "$REPO" add .env
git -C "$REPO" -c user.name=Smoke -c user.email=smoke@example.com commit -qm "add config"

echo "Creating admin $EMAIL"
printf '%s\n' "$PASSWORD" | docker compose exec -T backend \
    python -m backend.scripts.manage_users create "$EMAIL" --role admin --password-stdin

TOKEN=$(curl -fsS -H 'Content-Type: application/json' \
    -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" "$API/api/v1/auth/login" | field access_token)
[ -n "$TOKEN" ] || fail "login returned no token"
AUTH="Authorization: Bearer $TOKEN"

echo "Registering target and starting scan"
curl -fsS -o /dev/null -H "$AUTH" -H 'Content-Type: application/json' \
    -d "{\"id\":\"$RUN_ID\",\"provider\":\"generic_git\",\"url\":\"/repos/$RUN_ID\"}" \
    "$API/api/v1/targets"
SCAN=$(curl -fsS -H "$AUTH" -H 'Content-Type: application/json' \
    -d "{\"target_id\":\"$RUN_ID\",\"options\":{\"scan_history\":true}}" "$API/api/v1/scans")
SCAN_ID=$(echo "$SCAN" | field scan_id)
[ -n "$SCAN_ID" ] || fail "scan was not created: $SCAN"

STATUS=""
for _ in $(seq 1 30); do
    RESULT=$(curl -fsS -H "$AUTH" "$API/api/v1/scans/$SCAN_ID")
    STATUS=$(echo "$RESULT" | field status)
    case "$STATUS" in completed|failed) break ;; esac
    sleep 2
done
echo "Scan $SCAN_ID: $RESULT"
[ "$STATUS" = "completed" ] || fail "scan did not complete"
COUNT=$(echo "$RESULT" | field finding_count)
[ "${COUNT:-0}" -ge 1 ] || fail "expected at least one finding"

FINDINGS=$(curl -fsS -H "$AUTH" "$API/api/v1/findings?repository=$RUN_ID")
echo "$FINDINGS" | grep -q '"file_path":".env"' || fail "the .env finding is missing"
case "$RESULT$FINDINGS" in *"$SECRET"*) fail "secret material leaked into an API response" ;; esac

echo "PASS: container scan found $COUNT finding(s) without exposing the secret"
