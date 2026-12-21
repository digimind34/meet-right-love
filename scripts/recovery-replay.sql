-- Offline, isolated restore only. Never run against a serving project.
-- Verify the manifest signature, completeness, project identity and independent count first.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE recovery_input(hash text PRIMARY KEY, recorded timestamptz NOT NULL);
\copy recovery_input FROM 'deleted-identities.csv' WITH (FORMAT csv, HEADER)
SELECT 1 / ((count(*) = :expected_count)::integer) FROM recovery_input;
INSERT INTO mrl_recovery.erased(digest,recorded)
SELECT decode(hash,'hex'),recorded FROM recovery_input ON CONFLICT DO NOTHING;
SELECT mrl_recovery.quarantine() AS pending_purges;
COMMIT;
-- Keep traffic closed. Run the erasure worker to completion before the final absence checks.