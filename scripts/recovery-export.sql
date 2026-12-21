-- Run in psql as the recovery operator before a restore, with application writes frozen.
-- Use an encrypted mount outside the database backup and a fresh directory on every export.
\set ON_ERROR_STOP on
\copy (SELECT encode(digest,'hex'),recorded FROM mrl_recovery.erased ORDER BY recorded,digest) TO 'deleted-identities.csv' WITH (FORMAT csv, HEADER)
SELECT count(*) AS receipts,max(recorded) AS newest FROM mrl_recovery.erased;