-- a-first-path-1201. UNAPPLIED: track-A applies by hand, before FIRST_LANDING_PATH_ENABLED is set.
-- One pathname per account: the first page the browser opened (no query, no hash, no referrer, no id).
SET lock_timeout = '3s';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS first_landing_path text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_first_landing_path_shape'
                 AND conrelid = 'public.users'::regclass) THEN
    ALTER TABLE public.users ADD CONSTRAINT users_first_landing_path_shape CHECK (
      first_landing_path IS NULL OR (
        length(first_landing_path) <= 120
        AND first_landing_path ~ '^/([a-z0-9][a-z0-9._~-]{0,79}(/[a-z0-9][a-z0-9._~-]{0,79}){0,2})?$'
      )
    ) NOT VALID;
  END IF;
END $$;
ALTER TABLE public.users VALIDATE CONSTRAINT users_first_landing_path_shape;
COMMENT ON COLUMN public.users.first_landing_path IS 'First page (pathname only) the browser opened before sign-up (a-first-path-1201): written once at signup while FIRST_LANDING_PATH_ENABLED is on; NULL when unknown, never a guess.';
