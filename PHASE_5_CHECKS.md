# Phase 5 preview verification

Branch phase5-trust started at merge 655bc61. Production remains disabled. No live provider or price activation is included.

## Hosted preview

Two independent browser contexts used fictional adult profiles and sample illustrations. With an active boost, a positive visibility control and one pending like, enabling either hide setting removed the other member from discovery, incoming likes and profile photo access. The pending reciprocal like failed. The database check found zero matches. Both application roles failed to read ChurchAffiliation with SQLSTATE 42501. The privacy role could read affiliation data but failed to read User with 42501 and had no Profile read privilege.

The final hosted walkthrough used a simulated Premium membership and spent a boost credit. Cancellation preserved access through the fixture period. An unauthorised account could not open the staff queue. Profile and chat JPEG uploads with no moderation credentials returned 503, an empty object and Retry-After 5. Simulated illustrations are generated on the server.

## Hosted deletion drill

The test created a disposable confirmed Supabase Auth identity, signed in twice in independent browser contexts, and completed onboarding. Before deletion, the fixture had an encrypted affiliation, two usable sample photos, an active paid entitlement fixture, a conversation, an active Share Date link and two or more sessions. An unsigned call to the worker returned 403 without deleting the account. The export excluded the private entry.

The delete request returned 200. Direct database checks found zero auth sessions, zero encrypted affiliation rows and zero matching user, profile, media, purchase, message, verification, device, share and safety records. Both clients lost account access. Auth lookup found no user. The previously valid share and photo URL stopped working. Repeating the drill after migration 0005 also confirmed a recovery receipt persisted outside the deleted member rows. The worker receives a signed application member ID, derives the auth identity on the server and requires the deleting state. No Auth administrator credential is deployed to Vercel.

## Local and fixture tests

- Mobile Playwright covered the 18+ gate, filters, matching, chat, badges, video with simulated devices, link and attachment revocation, plan changes, Premium gates, boost consumption, gift, export and deletion.
- The staff test used local Supabase MFA. It checked pre-MFA denial, report review, suspension, reinstatement, shadow restriction, audit trails, shared device signals, multiple independent reports, vouch cycles, a neutral unanswered introduction and a higher risk score after abuse evidence.
- The billing adapter accepted a signed test envelope and rejected an invalid signature. Duplicate subscription events produced one credit. Cancellation, payment failure and expiry used fixture state. No Stripe account, live checkout, tax filing or provider retry was used.
- The restore drill saved a synthetic member row, purged it, replayed its separate receipt against an older logical snapshot inside an isolated local transaction, quarantined the restored member, ran the purge again, and rejected reactivation. The R2 test checked signing, destination, method, refusal of unexpected keys and propagation of storage failures against a stub.

## Remaining evidence required before beta

There was no accessible Supabase preview backup to roll back and no provisioned R2 bucket. No hosted restore, provider backup expiry or physical R2 object removal is claimed. The synthetic restore test is narrower than a full database and Auth restore. Keep the restore gate closed until the independent deletion journal, retention schedule, real storage and a full isolated restore drill are verified. The public privacy text and terms require review. See RUNBOOK.md for activation and incident procedures.