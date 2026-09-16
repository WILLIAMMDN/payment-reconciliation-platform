#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# verify-supabase-storage.sh
# Validates Supabase Storage 'avatars' bucket migration and RLS policies
# against a live PostgreSQL database.
# ==============================================================================

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

MIGRATION_FILE="infra/supabase/migrations/20260916150000_user_profile_avatars.sql"

if [ ! -f "$MIGRATION_FILE" ]; then
  echo "[-] Migration file not found: $MIGRATION_FILE" >&2
  exit 1
fi

echo "=== [1/4] Verifying PostgreSQL availability ==="
if ! docker compose exec -T postgres pg_isready -U recon_user -d recon_db > /dev/null 2>&1; then
  echo "[*] Starting postgres service via docker compose..."
  docker compose up -d postgres
  until docker compose exec -T postgres pg_isready -U recon_user -d recon_db > /dev/null 2>&1; do
    echo "Waiting for postgres to become ready..."
    sleep 1
  done
fi
echo "[+] PostgreSQL is ready."

PSQL="docker compose exec -T postgres psql -U recon_user -d recon_db -v ON_ERROR_STOP=1"

echo "=== [2/4] Setting up Supabase Storage & Auth base schemas in test DB ==="
$PSQL << 'EOF' > /dev/null
CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS storage;

CREATE OR REPLACE FUNCTION storage.foldername(name text)
RETURNS text[]
LANGUAGE plpgsql
AS $function$
DECLARE
_parts text[];
BEGIN
    select string_to_array(name, '/') into _parts;
    return _parts[1:array_length(_parts,1)-1];
END
$function$;

CREATE TABLE IF NOT EXISTS storage.buckets (
    id text PRIMARY KEY,
    name text NOT NULL,
    owner uuid,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now(),
    public boolean DEFAULT false,
    avif_autodetection boolean DEFAULT false,
    file_size_limit bigint,
    allowed_mime_types text[],
    owner_id text
);

CREATE TABLE IF NOT EXISTS storage.objects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id text REFERENCES storage.buckets(id),
    name text,
    owner uuid,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now(),
    last_accessed_at timestamptz DEFAULT now(),
    metadata jsonb,
    path_tokens text[] GENERATED ALWAYS AS (string_to_array(name, '/')) STORED,
    version text,
    owner_id text
);

-- The managed Supabase platform already has RLS enabled on storage.objects.
-- Our local PostgreSQL test double must enable it explicitly so policy tests
-- exercise the same behavior without requiring the production migration to
-- ALTER a managed table it does not own.
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA storage TO authenticated, anon;
GRANT ALL ON TABLE storage.objects TO authenticated;
GRANT SELECT ON TABLE storage.objects TO anon;
GRANT ALL ON TABLE storage.buckets TO authenticated;
GRANT SELECT ON TABLE storage.buckets TO anon;
EOF
echo "[+] Base schema and helper functions installed."

echo "=== [3/4] Applying migration $MIGRATION_FILE ==="
$PSQL < "$MIGRATION_FILE" > /dev/null
echo "[+] Migration applied successfully."

# Re-applying to test idempotency
$PSQL < "$MIGRATION_FILE" > /dev/null
echo "[+] Migration idempotency verified."

echo "=== [4/4] Executing RLS & Security Policy Test Suite ==="

run_test() {
  local desc="$1"
  local sql="$2"
  local expected="$3"
  
  local output
  output=$(echo "$sql" | docker compose exec -T postgres psql -U recon_user -d recon_db -t -A 2>&1 || true)
  
  if echo "$output" | grep -q "$expected"; then
    echo "  [PASS] $desc"
  else
    echo "  [FAIL] $desc"
    echo "         Expected to match: $expected"
    echo "         Actual output:     $output"
    exit 1
  fi
}

USER_A="11111111-1111-1111-1111-111111111111"
USER_B="22222222-2222-2222-2222-222222222222"

# Reset objects table before test suite
$PSQL -c "DELETE FROM storage.objects;" > /dev/null

# 1. Bucket config validation
run_test "Bucket configuration (private, 5MB limit, valid MIME allowlist)" \
  "SELECT public::text || '|' || file_size_limit::text || '|' || allowed_mime_types::text FROM storage.buckets WHERE id = 'avatars';" \
  "false|5242880|{image/jpeg,image/png,image/webp}"

# 2. User A: INSERT own avatar
run_test "User A can upload own avatar (A/avatar.jpg)" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', '$USER_A/avatar.jpg');
   SELECT count(*) FROM storage.objects WHERE name = '$USER_A/avatar.jpg';" \
  "1"

# 3. User A: SELECT own avatar
run_test "User A can read own avatar (A/avatar.jpg)" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   SELECT count(*) FROM storage.objects WHERE name = '$USER_A/avatar.jpg';" \
  "1"

# 4. User A: UPDATE own avatar
run_test "User A can update own avatar (A/avatar.jpg)" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   UPDATE storage.objects SET metadata = '{\"version\": 2}'::jsonb WHERE name = '$USER_A/avatar.jpg';
   SELECT metadata->>'version' FROM storage.objects WHERE name = '$USER_A/avatar.jpg';" \
  "2"

# 5. User A cannot INSERT into User B's folder
run_test "User A CANNOT upload to User B's folder (B/avatar.jpg) -> RLS error" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', '$USER_B/avatar.jpg');" \
  "violates row-level security policy"

# 6. Pre-insert User B's avatar with superuser to test cross-user isolation
$PSQL -c "INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', '$USER_B/avatar.jpg');" > /dev/null

# 7. User A cannot SELECT User B's avatar
run_test "User A CANNOT read User B's avatar (B/avatar.jpg) -> 0 rows" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   SELECT count(*) FROM storage.objects WHERE name = '$USER_B/avatar.jpg';" \
  "0"

# 8. User A cannot UPDATE User B's avatar
run_test "User A CANNOT update User B's avatar (B/avatar.jpg) -> 0 updated" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   WITH updated AS (UPDATE storage.objects SET metadata = '{\"hacked\": true}'::jsonb WHERE name = '$USER_B/avatar.jpg' RETURNING 1)
   SELECT count(*) FROM updated;" \
  "0"

# 9. User A cannot DELETE User B's avatar
run_test "User A CANNOT delete User B's avatar (B/avatar.jpg) -> 0 deleted" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   WITH deleted AS (DELETE FROM storage.objects WHERE name = '$USER_B/avatar.jpg' RETURNING 1)
   SELECT count(*) FROM deleted;" \
  "0"

# 10. User A can DELETE own avatar
run_test "User A can delete own avatar (A/avatar.jpg)" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   DELETE FROM storage.objects WHERE name = '$USER_A/avatar.jpg';
   SELECT count(*) FROM storage.objects WHERE name = '$USER_A/avatar.jpg';" \
  "0"

# 11. Path traversal attempt is rejected
run_test "Path traversal attempt ($USER_A/../$USER_B/avatar.jpg) is rejected by RLS" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', '$USER_A/../$USER_B/avatar.jpg');" \
  "violates row-level security policy"

# 12. Nested subfolder attempt is rejected
run_test "Nested subfolder attempt ($USER_A/subfolder/avatar.jpg) is rejected by RLS" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', '$USER_A/subfolder/avatar.jpg');" \
  "violates row-level security policy"

# 13. Root file attempt without user folder is rejected
run_test "Root upload without folder (avatar.jpg) is rejected by RLS" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'avatar.jpg');" \
  "violates row-level security policy"

# 14. Anon role is rejected
run_test "Unauthenticated/anon role CANNOT read avatars" \
  "SET ROLE anon;
   RESET request.jwt.claims;
   SELECT count(*) FROM storage.objects;" \
  "0"

# 15. Bucket isolation: avatars policies do not grant access to payment-evidence
$PSQL -c "INSERT INTO storage.buckets (id, name, public) VALUES ('payment-evidence', 'payment-evidence', false) ON CONFLICT (id) DO NOTHING;" > /dev/null
$PSQL -c "INSERT INTO storage.objects (bucket_id, name) VALUES ('payment-evidence', '$USER_A/evidence.jpg') ON CONFLICT DO NOTHING;" > /dev/null

run_test "Avatar policies do not grant access to payment-evidence bucket objects" \
  "SET ROLE authenticated;
   SET request.jwt.claims = '{\"sub\": \"$USER_A\", \"role\": \"authenticated\"}';
   SELECT count(*) FROM storage.objects WHERE bucket_id = 'payment-evidence';" \
  "0"

# Clean up
$PSQL -c "DELETE FROM storage.objects; DELETE FROM storage.buckets WHERE id IN ('avatars', 'payment-evidence');" > /dev/null

echo ""
echo "=== ALL 15 SUPABASE STORAGE TESTS PASSED SUCCESSFULLY ==="
