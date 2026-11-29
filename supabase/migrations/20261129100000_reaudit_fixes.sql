-- Fixes from the second security audit. Safe to run more than once.
-- Deploy the app code from the same change first, then run this file: the
-- code works with and without it, but the old code expects some of what this
-- removes (the user-callable claim_analysis, the owner delete rule on images).
--
--  1. claim_analysis() is server-only and takes no timing or cap values from
--     the caller.
--  2. A post an admin took down stays down.
--  3. Suspended accounts can't write with a token issued before the ban.
--  4. Likes, bookmarks, follows and collections: timestamps are set by the
--     database, not the client.
--  5. consume_rate_limit(): the database holds the ceilings.
--  6. Reporters no longer see which admin handled their report.
--  7. Only the server deletes published images.
--  8. Avatars: only Google account-photo paths.
--  9. Publishing another user's design gives one error for every case.
-- 10. Usernames that look official are reserved.

------------------------------------------------------------------------------
-- 1. claim_analysis(): server-only.
--    Attack closed: any signed-in user could call it directly with a short
--    stale window and a huge cap, keep a few rows on "processing" without
--    running anything, and every other user got "busy" indefinitely. Now only
--    the service role can call it, after the app has checked the user, the
--    daily run limit and the budget, and each claimed row is finished or
--    failed by the run that claimed it.
------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.claim_analysis(uuid, integer, integer);

CREATE OR REPLACE FUNCTION public.claim_analysis(
  p_user_id uuid,
  p_source_id uuid,
  p_stale_seconds integer DEFAULT 600,
  p_max_running integer DEFAULT 5
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  stale interval := make_interval(secs => greatest(coalesce(p_stale_seconds, 600), 60));
  a record;
  has_row boolean;
  new_id uuid;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = p_user_id
      AND NOT coalesce(u.is_anonymous, false)
      AND (u.banned_until IS NULL OR u.banned_until <= now())
  ) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sources WHERE id = p_source_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'Source not found' USING ERRCODE = '42501';
  END IF;

  -- One lock for all claims: they are short, and it makes the counts below exact.
  PERFORM pg_advisory_xact_lock(hashtext('claim_analysis:global'));

  SELECT id, status, updated_at INTO a
  FROM public.analyses
  WHERE source_id = p_source_id
  ORDER BY (status = 'completed') DESC, (status = 'processing') DESC, updated_at DESC
  LIMIT 1;
  has_row := FOUND;

  IF has_row THEN
    IF a.status = 'completed' THEN
      RETURN NULL;
    END IF;
    IF a.status = 'processing' AND a.updated_at > NOW() - stale THEN
      RETURN NULL;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.analyses x JOIN public.sources s ON s.id = x.source_id
    WHERE s.user_id = p_user_id AND x.source_id <> p_source_id
      AND x.status = 'processing' AND x.updated_at > NOW() - stale
  ) THEN
    RAISE EXCEPTION 'ANALYSIS_IN_PROGRESS' USING ERRCODE = 'P0001';
  END IF;

  IF (SELECT count(*) FROM public.analyses x
      WHERE x.status = 'processing' AND x.updated_at > NOW() - stale) >= greatest(coalesce(p_max_running, 5), 1) THEN
    RAISE EXCEPTION 'ANALYSIS_BUSY' USING ERRCODE = 'P0001';
  END IF;

  IF NOT has_row THEN
    INSERT INTO public.analyses (source_id, status) VALUES (p_source_id, 'processing') RETURNING id INTO new_id;
    RETURN new_id;
  END IF;

  UPDATE public.analyses SET status = 'processing', updated_at = NOW() WHERE id = a.id;
  RETURN a.id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_analysis(uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_analysis(uuid, uuid, integer, integer) TO service_role;

------------------------------------------------------------------------------
-- 2. Moderation sticks.
--    Attack closed: an admin "unpublish" only set the post to private, and the
--    owner could set it back to public (or press Publish again); after an
--    admin "delete" the owner could post the same design again. The admin
--    action now marks the design, users can't write the column (designs has
--    no UPDATE grant), and publishing that design, or any other design of the
--    same quote or insight by the same user, is refused for user requests.
--    The service role (admin code) can still clear the mark.
--
-- 9. The same trigger first refuses a post whose user_id isn't the caller, and
--    gives one message whether the design is missing or someone else's.
--    Before, the different errors showed whether a design id existed and
--    whether another user's private quote was verified.
------------------------------------------------------------------------------
ALTER TABLE public.designs ADD COLUMN IF NOT EXISTS moderated_at timestamptz;

CREATE OR REPLACE FUNCTION public.enforce_post_publish_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  end_user boolean := public.request_role() IN ('authenticated', 'anon');
  d_user uuid;
  d_quote uuid;
  d_insight uuid;
  d_moderated timestamptz;
  q_status text;
BEGIN
  IF NEW.visibility NOT IN ('public', 'unlisted') THEN
    RETURN NEW;
  END IF;

  IF end_user AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only publish your own designs' USING ERRCODE = '42501';
  END IF;

  SELECT user_id, quote_id, insight_id, moderated_at INTO d_user, d_quote, d_insight, d_moderated
  FROM designs WHERE id = NEW.design_id;
  IF NOT FOUND OR d_user IS DISTINCT FROM NEW.user_id THEN
    RAISE EXCEPTION 'You can only publish your own designs' USING ERRCODE = '42501';
  END IF;

  IF end_user AND (
    d_moderated IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM designs m
      WHERE m.user_id = d_user
        AND m.moderated_at IS NOT NULL
        AND ((d_quote IS NOT NULL AND m.quote_id = d_quote)
          OR (d_insight IS NOT NULL AND m.insight_id = d_insight))
    )
  ) THEN
    RAISE EXCEPTION 'MODERATED: this content was removed by a moderator' USING ERRCODE = '42501';
  END IF;

  IF d_quote IS NOT NULL THEN
    SELECT verification_status INTO q_status FROM quotes WHERE id = d_quote;
    IF q_status IS DISTINCT FROM 'verified' THEN
      RAISE EXCEPTION 'Only verified quotes can be published' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_post_publish_rules() FROM PUBLIC, anon, authenticated;

------------------------------------------------------------------------------
-- 3. Suspended accounts can't write.
--    Attack closed: a suspension bans the account and ends its sessions, but
--    an access token issued before that stays valid until it expires (an hour
--    by default), and the API accepted writes with it: comments, follows,
--    posts, deleting their own content. These RESTRICTIVE policies sit on top
--    of the existing ones, so every write also needs an account that isn't
--    banned right now. One indexed lookup per statement.
------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.account_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = auth.uid() AND u.banned_until IS NOT NULL AND u.banned_until > now()
  )
$$;

REVOKE ALL ON FUNCTION public.account_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_active() TO authenticated;

DO $do$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'sources', 'designs', 'posts', 'comments', 'likes', 'bookmarks',
    'follows', 'collections', 'collection_items'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "active account: insert" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "active account: update" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "active account: delete" ON public.%I', t);
    EXECUTE format('CREATE POLICY "active account: insert" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.account_active()))', t);
    EXECUTE format('CREATE POLICY "active account: update" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT public.account_active())) WITH CHECK ((SELECT public.account_active()))', t);
    EXECUTE format('CREATE POLICY "active account: delete" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT public.account_active()))', t);
  END LOOP;
END;
$do$;

------------------------------------------------------------------------------
-- 4. Timestamps on likes, bookmarks, follows and collections are the
--    database's.
--    Attack closed: these tables still had full INSERT and UPDATE grants, so a
--    client could send created_at / added_at itself. Backdated rows slipped
--    past the hourly backstop on collections and collection items, and
--    follows could be dated in the future. Clients may now write only the
--    columns the app writes. Nothing in the app updates these rows.
------------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.likes, public.bookmarks, public.follows,
  public.collections, public.collection_items FROM anon, authenticated;
GRANT INSERT (user_id, post_id) ON public.likes, public.bookmarks TO authenticated;
GRANT INSERT (follower_id, following_id) ON public.follows TO authenticated;
GRANT INSERT (user_id, name, description) ON public.collections TO authenticated;
GRANT UPDATE (name, description) ON public.collections TO authenticated;
GRANT INSERT (collection_id, item_type, quote_id, insight_id, post_id) ON public.collection_items TO authenticated;

------------------------------------------------------------------------------
-- 5. consume_rate_limit(): the ceilings live here.
--    Attack closed: the caller chose the limit and window, so calling it
--    directly with limit 1000 and a 1 second window wrote thousands of rows a
--    minute. The caller can now only ask for a stricter limit than this table
--    (the app sends the values in utils/rate-limit.ts, which must not exceed
--    these). Adds preflight_daily: link checks per day, which spend the shared
--    YouTube Data API quota.
------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_action TEXT,
  p_limit INTEGER,
  p_window_seconds INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid UUID := auth.uid();
  lim INTEGER;
  win INTEGER;
  used INTEGER;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF coalesce((auth.jwt() ->> 'is_anonymous'), 'false') = 'true' THEN
    RETURN FALSE;
  END IF;

  SELECT v.l, v.w INTO lim, win
  FROM (VALUES
    ('source_create', 5, 86400),
    ('analysis_run', 10, 86400),
    ('preflight', 60, 3600),
    ('preflight_daily', 100, 86400),
    ('publish', 30, 3600),
    ('feedback', 5, 3600),
    ('report', 20, 3600),
    ('comment', 10, 60),
    ('comment_daily', 200, 86400),
    ('like', 120, 60),
    ('bookmark', 120, 60),
    ('follow', 60, 60),
    ('design_save', 120, 3600),
    ('collection_create', 30, 3600),
    ('profile_update', 30, 3600)
  ) AS v(a, l, w)
  WHERE v.a = p_action;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown rate limit action' USING ERRCODE = '22023';
  END IF;
  lim := least(lim, greatest(coalesce(p_limit, lim), 1));
  win := greatest(win, least(coalesce(p_window_seconds, win), 86400));

  PERFORM pg_advisory_xact_lock(hashtext(uid::text || ':' || p_action));

  SELECT count(*) INTO used
  FROM public.rate_limit_events
  WHERE user_id = uid
    AND action = p_action
    AND created_at > NOW() - make_interval(secs => win);

  IF used >= lim THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.rate_limit_events (user_id, action) VALUES (uid, p_action);

  DELETE FROM public.rate_limit_events
  WHERE user_id = uid AND created_at < NOW() - INTERVAL '2 days';

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) TO authenticated;

------------------------------------------------------------------------------
-- 6. Reports: no reader policy for reporters.
--    Attack closed: a reporter could read their reports' resolved_by and look
--    up the admin who handled them. The app never reads reports with a user
--    session; the admin pages use the service role.
------------------------------------------------------------------------------
DROP POLICY IF EXISTS "reports: read own" ON public.reports;

------------------------------------------------------------------------------
-- 7. Only the server deletes published images.
--    Attack closed: after a publish was checked, the owner could delete the
--    checked PNG and upload anything else to the same path with the same
--    signed upload token while it was still valid. The server now removes
--    images with the service role (app/actions/publish.ts, settings.ts).
------------------------------------------------------------------------------
DROP POLICY IF EXISTS "public_graphics: owners delete own files" ON storage.objects;

------------------------------------------------------------------------------
-- 8. Avatars: Google account photos only (/a/ and the older /a-/ paths), the
--    same paths next.config.ts lets next/image load. Other paths on that host
--    passed this check but failed in next/image.
------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sanitize_profile_avatar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.avatar_url IS NOT NULL
     AND (
       char_length(NEW.avatar_url) > 2048
       OR NEW.avatar_url !~ '^https://lh3\.googleusercontent\.com/a-?/[A-Za-z0-9/_=.%~+-]*(\?[A-Za-z0-9/_=.%~+&-]*)?$'
     ) THEN
    NEW.avatar_url := NULL;
  END IF;
  RETURN NEW;
END;
$$;

UPDATE public.profiles
SET avatar_url = NULL
WHERE avatar_url IS NOT NULL
  AND avatar_url !~ '^https://lh3\.googleusercontent\.com/a-?/[A-Za-z0-9/_=.%~+-]*(\?[A-Za-z0-9/_=.%~+&-]*)?$';

------------------------------------------------------------------------------
-- 10. Reserved usernames.
--     Attack closed: a user could rename themselves "admin", "support" or
--     "verbatim_team" and look official, or take a guest_ name, which the
--     admin stats treat as a guest. Applies only when a user changes their
--     own username; existing names and new accounts are untouched.
------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refuse_reserved_username()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.request_role() = 'authenticated'
     AND NEW.username IS DISTINCT FROM OLD.username
     AND (
       lower(NEW.username) ~ '^(guest_|verbatim|admin)'
       OR lower(NEW.username) IN ('administrator', 'moderator', 'mod', 'mods', 'staff', 'support',
                                  'help', 'official', 'root', 'system', 'team', 'security')
     ) THEN
    RAISE EXCEPTION 'USERNAME_RESERVED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.refuse_reserved_username() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS refuse_reserved_username ON public.profiles;
CREATE TRIGGER refuse_reserved_username
BEFORE UPDATE OF username ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.refuse_reserved_username();
