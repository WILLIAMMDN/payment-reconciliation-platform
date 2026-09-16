-- Migration: 20260916150000_user_profile_avatars.sql
-- Purpose: Provision private 'avatars' storage bucket and user-isolated RLS policies
-- Product: Qadra Personal Profile

-- 1. Create or update the 'avatars' bucket as private with strict size and MIME constraints
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'avatars',
    'avatars',
    false,
    5242880, -- 5 MB (5 * 1024 * 1024 bytes)
    ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Managed Supabase already owns/enables RLS on storage.objects.
-- Do not ALTER that table here: project migration roles are not its owner.

-- 2. Storage Policies for 'avatars' bucket
-- Rule: An authenticated user can only SELECT, INSERT, UPDATE, and DELETE objects
-- within their own folder where (storage.foldername(name))[1] == auth.uid()::text.
-- Enforces single-depth hierarchy (<AUTH_USER_ID>/<filename>) and prevents path traversal.

-- Policy: SELECT own avatar
DROP POLICY IF EXISTS "avatars_select_own" ON storage.objects;
CREATE POLICY "avatars_select_own"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND name NOT LIKE '%..%'
);

-- Policy: INSERT own avatar
DROP POLICY IF EXISTS "avatars_insert_own" ON storage.objects;
CREATE POLICY "avatars_insert_own"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND name NOT LIKE '%..%'
);

-- Policy: UPDATE own avatar
DROP POLICY IF EXISTS "avatars_update_own" ON storage.objects;
CREATE POLICY "avatars_update_own"
ON storage.objects FOR UPDATE
TO authenticated
USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND name NOT LIKE '%..%'
)
WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND name NOT LIKE '%..%'
);

-- Policy: DELETE own avatar
DROP POLICY IF EXISTS "avatars_delete_own" ON storage.objects;
CREATE POLICY "avatars_delete_own"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND name NOT LIKE '%..%'
);
