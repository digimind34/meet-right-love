SET search_path TO public,extensions;
CREATE TABLE "Interaction" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actorId" uuid NOT NULL REFERENCES "User"(id),
  "targetId" uuid NOT NULL REFERENCES "User"(id),
  kind text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("actorId","targetId",kind)
);
ALTER TABLE "Interaction" ENABLE ROW LEVEL SECURITY;
CREATE INDEX interaction_by_target ON "Interaction"("targetId",kind,"updatedAt");
CREATE INDEX likes_per_day ON "Like" ("actorId",decision,"createdAt");
CREATE INDEX report_pair ON "Report" ("reporterId","subjectId");
CREATE INDEX verify_current ON "Verification" ("userId",status,"expiresAt");
CREATE INDEX inbox_by_time ON "Notification" ("userId","createdAt");
CREATE INDEX matches_reverse ON "Match" ("memberB","memberA");
CREATE INDEX media_hash ON "Media"(digest);
CREATE VIEW public.member_age WITH (security_barrier=true) AS
 SELECT id,extract(year from age((now() at time zone 'America/Toronto')::date,dob::date))::integer AS years FROM public."User"
 WHERE status='active' AND dob IS NOT NULL;
REVOKE ALL ON public.member_age FROM PUBLIC;
DO $$ BEGIN
IF EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN
 REVOKE ALL ON public.member_age,public."Interaction" FROM anon,authenticated;
END IF;
IF EXISTS(SELECT FROM pg_roles WHERE rolname='mrl_member') THEN
 GRANT SELECT ON public.member_age TO mrl_member;
 GRANT SELECT,INSERT,UPDATE ON public."Interaction" TO mrl_member;
 CREATE POLICY member_only ON public."Interaction" TO mrl_member USING(true) WITH CHECK(true);
END IF;
END $$;
CREATE FUNCTION public.mrl_area() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,extensions AS $$
DECLARE loc float8[];
BEGIN
loc := CASE NEW.city
WHEN 'Scarborough' THEN ARRAY[-79.25,43.77] WHEN 'Mississauga' THEN ARRAY[-79.64,43.59]
WHEN 'Oshawa' THEN ARRAY[-78.86,43.9] WHEN 'Brampton' THEN ARRAY[-79.76,43.73]
WHEN 'Markham' THEN ARRAY[-79.33,43.85] WHEN 'Vaughan' THEN ARRAY[-79.5,43.84]
WHEN 'Ajax' THEN ARRAY[-79.02,43.85] WHEN 'Pickering' THEN ARRAY[-79.09,43.84]
WHEN 'Oakville' THEN ARRAY[-79.69,43.45] WHEN 'Whitby' THEN ARRAY[-78.94,43.9]
WHEN 'Richmond Hill' THEN ARRAY[-79.44,43.88] WHEN 'Milton' THEN ARRAY[-79.88,43.52]
WHEN 'Burlington' THEN ARRAY[-79.8,43.33] ELSE ARRAY[-79.38,43.65] END;
NEW.location := ST_SetSRID(ST_MakePoint(loc[1],loc[2]),4326)::geography;
RETURN NEW;
END $$;
CREATE TRIGGER set_area BEFORE INSERT OR UPDATE OF city ON "Profile" FOR EACH ROW EXECUTE FUNCTION public.mrl_area();
UPDATE "Profile" SET city=city WHERE location IS NULL;
-- Only a generic invalidation crosses Realtime. Messages are always fetched through authorization.
CREATE FUNCTION public.mrl_signal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE subject text;
BEGIN
 IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NULL THEN RETURN NEW; END IF;
 SELECT "authId" INTO subject FROM public."User" WHERE id=NEW."userId";
 IF subject ~ '^[0-9a-f-]{36}$' THEN
  PERFORM realtime.send('{}'::jsonb,'refresh','member:'||subject,true);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.mrl_signal() FROM PUBLIC;
CREATE TRIGGER signal_member AFTER INSERT OR UPDATE OF "resource" ON "Notification" FOR EACH ROW EXECUTE FUNCTION public.mrl_signal();
DO $$ BEGIN
IF to_regclass('realtime.messages') IS NOT NULL THEN
 EXECUTE 'CREATE POLICY mrl_private_receive ON realtime.messages FOR SELECT TO authenticated USING (extension = ''broadcast'' AND realtime.topic() = ''member:'' || auth.uid()::text)';
END IF;
END $$;