BEGIN;
ALTER TABLE "User" ADD COLUMN "lastActive" timestamp NOT NULL DEFAULT now();
CREATE INDEX user_activity ON "User" ("lastActive");
CREATE TABLE "SafetyEvent" (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "createdAt" timestamp NOT NULL DEFAULT now(),subject uuid NOT NULL,actor uuid,kind text NOT NULL,detail text NOT NULL);
CREATE INDEX safety_subject ON "SafetyEvent"(subject,kind,"createdAt");
CREATE TABLE "Purchase"(ref text PRIMARY KEY,"createdAt" timestamp NOT NULL DEFAULT now(),"userId" uuid NOT NULL REFERENCES "User"(id),customer text,item text NOT NULL,state text NOT NULL,until timestamp NOT NULL);
CREATE INDEX purchase_owner ON "Purchase"("userId",until);
ALTER TABLE "SafetyEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Purchase" ENABLE ROW LEVEL SECURITY;
-- Invoked only after external objects and the isolated affiliation have been removed.
CREATE FUNCTION public.purge_member(u uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pairs uuid[]; threads uuid[]; profiles uuid[];
BEGIN
PERFORM 1 FROM public."User" WHERE id=u AND status='deleting' FOR UPDATE;
IF NOT FOUND THEN RETURN false; END IF;
SELECT array_agg(id) INTO pairs FROM public."Match" WHERE u IN ("memberA","memberB");
SELECT array_agg(id) INTO threads FROM public."Conversation" WHERE "matchId"=ANY(pairs);
SELECT array_agg(id) INTO profiles FROM public."Profile" WHERE "userId"=u;
DELETE FROM public."StaffAction" WHERE "staffId"=u OR "reportId" IN (SELECT id FROM public."Report" WHERE u IN ("reporterId","subjectId"));
DELETE FROM public."Report" WHERE u IN ("reporterId","subjectId");
DELETE FROM public."Message" WHERE "conversationId"=ANY(threads) OR "senderId"=u;
DELETE FROM public."Call" WHERE "conversationId"=ANY(threads);
DELETE FROM public."Conversation" WHERE "matchId"=ANY(pairs);
DELETE FROM public."ShareDateRecord" WHERE "matchId"=ANY(pairs);
DELETE FROM public."MeetFeedback" WHERE "matchId"=ANY(pairs);
DELETE FROM public."Match" WHERE id=ANY(pairs);
DELETE FROM public."ProfileInterest" WHERE "profileId"=ANY(profiles);
DELETE FROM public."ProfileIntent" WHERE "profileId"=ANY(profiles);
DELETE FROM public."Photo" WHERE "profileId"=ANY(profiles);
DELETE FROM public."Profile" WHERE "userId"=u;
DELETE FROM public."ModerationReview" WHERE "mediaId" IN (SELECT id FROM public."Media" WHERE "ownerId"=u);
DELETE FROM public."Media" WHERE "ownerId"=u;
DELETE FROM public."Outbox" WHERE position(u::text in dedup)>0 OR position(u::text in payload::text)>0 OR payload->>'id' IN (SELECT id::text FROM public."Notification" WHERE "userId"=u OR resource=u::text);
DELETE FROM public."Notification" WHERE "userId"=u OR resource=u::text OR position(u::text in dedup)>0;
DELETE FROM public."SafetyEvent" WHERE subject=u OR actor=u;
DELETE FROM public."Vouch" WHERE u IN ("giverId","recipientId");
DELETE FROM public."Like" WHERE u IN ("actorId","targetId");
DELETE FROM public."Block" WHERE u IN ("actorId","targetId");
DELETE FROM public."Interaction" WHERE u IN ("actorId","targetId");
DELETE FROM public."BehavioralScore" WHERE "userId"=u;
DELETE FROM public."Purchase" WHERE "userId"=u;
DELETE FROM public."Subscription" WHERE "userId"=u;
DELETE FROM public."Boost" WHERE "userId"=u;
DELETE FROM public."Verification" WHERE "userId"=u;
DELETE FROM public."Device" WHERE "userId"=u;
DELETE FROM public."EventReservation" WHERE "userId"=u;
DELETE FROM public."User" WHERE id=u;
RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.purge_member(uuid) FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
FOREACH r IN ARRAY ARRAY['anon','authenticated','mrl_privacy','mrl_web','mrl_member'] LOOP
IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
EXECUTE format('REVOKE ALL ON public."Purchase",public."SafetyEvent" FROM %I',r);
EXECUTE format('REVOKE ALL ON FUNCTION public.purge_member(uuid) FROM %I',r);
END IF;
END LOOP;
IF EXISTS(SELECT FROM pg_roles WHERE rolname='mrl_member') THEN
GRANT EXECUTE ON FUNCTION public.purge_member(uuid) TO mrl_member;
GRANT SELECT,INSERT ON "SafetyEvent","PaymentEvent" TO mrl_member;
GRANT SELECT,INSERT,UPDATE ON "Purchase","Boost" TO mrl_member;
CREATE POLICY ops_member ON "SafetyEvent" TO mrl_member USING(true) WITH CHECK(true);
CREATE POLICY ops_member ON "PaymentEvent" TO mrl_member USING(true) WITH CHECK(true);
CREATE POLICY ops_member ON "Purchase" TO mrl_member USING(true) WITH CHECK(true);
CREATE POLICY ops_member ON "Boost" TO mrl_member USING(true) WITH CHECK(true);
END IF;
END $$;
COMMIT;