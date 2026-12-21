BEGIN;
CREATE SCHEMA IF NOT EXISTS mrl_recovery;
REVOKE ALL ON SCHEMA mrl_recovery FROM PUBLIC;
-- No contact information, profile fields or raw IDs.
CREATE TABLE mrl_recovery.erased (
  digest bytea PRIMARY KEY CHECK (octet_length(digest)=32),
  recorded timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON mrl_recovery.erased FROM PUBLIC;
CREATE FUNCTION mrl_recovery.guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE receipt bytea:=sha256(convert_to('auth:'||NEW."authId",'UTF8'));
BEGIN
 IF TG_OP='UPDATE' AND OLD."authId"<>NEW."authId" THEN RAISE EXCEPTION 'Immutable identity'; END IF;
 IF NEW.status='deleting' THEN
   INSERT INTO mrl_recovery.erased(digest) VALUES(receipt) ON CONFLICT DO NOTHING;
 ELSIF EXISTS(SELECT FROM mrl_recovery.erased WHERE digest=receipt) THEN
   RAISE EXCEPTION 'Retired identity' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mrl_recovery.guard() FROM PUBLIC;
CREATE TRIGGER guard_identity BEFORE INSERT OR UPDATE OF "authId",status ON public."User"
FOR EACH ROW EXECUTE FUNCTION mrl_recovery.guard();
-- Run offline after importing the independent receipts and before reopening any access.
CREATE FUNCTION mrl_recovery.quarantine() RETURNS integer LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE affected integer;
BEGIN
 UPDATE public."User" u SET status='deleting',"consentVersion"=gen_random_uuid()::text
 WHERE EXISTS(SELECT FROM mrl_recovery.erased r WHERE r.digest=sha256(convert_to('auth:'||u."authId",'UTF8')));
 GET DIAGNOSTICS affected=ROW_COUNT;
 RETURN affected;
END $$;
REVOKE ALL ON FUNCTION mrl_recovery.quarantine() FROM PUBLIC;
COMMIT;