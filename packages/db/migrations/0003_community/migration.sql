BEGIN;
UPDATE "Intent" SET slug='Open to relocate' WHERE slug='Open to relocating';
CREATE INDEX boost_active_window ON "Boost" ("userId","end",start);
CREATE VIEW public.active_boost WITH (security_barrier=true) AS
 SELECT DISTINCT "userId" FROM public."Boost"
 WHERE start <= timezone('UTC',now()) AND "end" > timezone('UTC',now());
REVOKE ALL ON public.active_boost FROM PUBLIC;
-- Event hosts are opaque partner references, never affiliation records.
CREATE TABLE "CommunityEvent" (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "hostRef" uuid NOT NULL, "startsAt" timestamptz NOT NULL,
 capacity integer NOT NULL CHECK (capacity > 0),
 "cancelledAt" timestamptz
);
CREATE TABLE "EventReservation" (
 "eventId" uuid NOT NULL REFERENCES "CommunityEvent"(id),
 "userId" uuid NOT NULL REFERENCES "User"(id),
 "reservedAt" timestamptz NOT NULL DEFAULT now(),
 "cancelledAt" timestamptz, "checkedInAt" timestamptz,
 "qrDigest" bytea UNIQUE CHECK (octet_length("qrDigest")=32),
 PRIMARY KEY ("eventId","userId")
);
ALTER TABLE "CommunityEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EventReservation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "CommunityEvent","EventReservation" FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','mrl_web','mrl_privacy','mrl_member'] LOOP
 IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
 EXECUTE format('REVOKE ALL ON public.active_boost,public."CommunityEvent",public."EventReservation" FROM %I',r);
 END IF;
 END LOOP;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='mrl_member') THEN GRANT SELECT ON public.active_boost TO mrl_member; END IF;
END $$;
COMMIT;