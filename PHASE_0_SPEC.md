# Meet Right Love (Christian) | Phase 0

**Decision requested** — Approve the GTA MVP, privacy boundaries and proposed operating defaults. No implementation is included.

## 1. One-page product spec

**Problem.** Nigerian Christians in the GTA looking for marriage often want shared faith and cultural understanding without advertising their dating life to their congregation. A church directory narrows choice and makes participation conspicuous. A broad dating feed leaves people guessing about faith, family and distance.

**Promise.** “Meet people across Toronto's Nigerian Christian community. Share what faith means to you. Keep your congregation private.” Use “thousands of Nigerian Christians across the GTA” only when substantiated, clearly distinguishing community size from active members.

**First members.** Adults 18+ across the GTA, initially young professionals in Toronto, Scarborough, Mississauga and Oshawa. Recruit across RCCG, Winners Chapel and CCC networks through partner links and QR codes. Everyone joins one pool. Partners receive no member lists, match data or verification role.

**Core loop**

1. **Sign up.** Confirm adult eligibility, email and mobile number. Explain privacy before asking for optional congregation information.
2. **Soft verify.** Publish an approved photo, denomination, interests and intentions. Offer three independent badge paths with a visible Skip action.
3. **Browse.** Show compatible people across the GTA. Explain shared interests and intent. Keep same-congregation hiding on by default.
4. **Match.** Like or pass privately. A reciprocal like opens one conversation.
5. **Chat.** Start from a profile prompt, exchange moderated images and optionally agree to a video call.
6. **Meet.** Offer a public-place checklist and Share Date. Ask privately whether a meeting happened. Never infer attendance from location.

**First cohort scorecard.** Proposed targets are hypotheses. Report weekly by signup or event cohort after each observation window closes. Exclude test accounts and confirmed abuse, deduplicate retries and show sample sizes. Activation means first publication of an eligible profile.

| Measure | Numerator / denominator | Pilot target |
|---|---|---:|
| D7 retention | Activated members who browse, like or chat 168–192 hours after activation / activated members | ≥25% |
| Match rate | Activated members with a mutual match within 7 days / activated members | ≥35% |
| First-message reply rate | Conversations with a response from the other member within 48 hours / conversations with a first human message | ≥45% |
| Offline-meet rate | Matches with at least one voluntary meeting confirmation within 30 days / all matches, including nonresponses | ≥10% |
| Optional verification completion | Activated members with any optional badge by day 7 / activated members | ≥30% |

Also measure survey response, empty feeds, reports per 1,000 conversations, review delays and match rates without badges. Investigate any confirmed privacy leak immediately. Pause affected discovery until contained.

---

## 2. Release scope and decisions

| Area | MVP acceptance criteria | After launch |
|---|---|---|
| Access | Email link, phone OTP, Google and Apple sign-in. All routes require both confirmed contacts before activation. Offer MFA and secure recovery. | Passkeys, expanded recovery |
| Profile | Collect private birth date, gender, preferred genders, coarse location, bio prompts, interests, photos, denomination and multiple intent labels. Preview public card and pause visibility. | Voice prompts, additional languages |
| Discovery | Free age, gender, distance presets, intent and single denomination filters. Default-on church privacy, like/pass, mutual matches, unmatch and empty-state guidance. | Compatibility experiments, curated introductions |
| Trust | Independent optional checks, visible badge explanations, expiry, revocation and appeal. No ID requirement for onboarding, discovery, matching or messaging. | Additional providers, vouch network analysis |
| Conversation | Matched text, moderated images, opt-in read receipts, mutual-consent WebRTC, end call and report. | Voice notes, group events |
| Safety | Block, report, appeal, Share Date, in-app safety centre, image screening and staffed review queue. | Scheduled check-ins, trusted contact groups |
| Notifications | Push for new match, message and verification status. Generic lock-screen copy, per-category controls and token removal. | Digests |
| Operations | MFA staff dashboard with queue, evidence, score factors, decisions, appeals and audit trail. | More extensive fraud analytics |
| Revenue | Web subscription, boosts, see eligible incoming likes, unlimited likes subject to abuse limits, opt-in receipts, multiple denominations and finer distance bands. | Tribe/language filters after consent and privacy review, native purchases |
| Community | Registration channels only. No church membership claims. | Optional partner-hosted meetups, RSVPs and event moderation |

**Profile vocabulary.** RCCG, Winners Chapel, CCC, Catholic, Anglican and Other are denomination choices. Other has no public free text. Intent examples include “Open to long-distance from Nigeria”, “Must raise children in the faith” and “Courtship toward marriage”. Long-distance is an intent signal. The pilot feed remains GTA-based.

**Badge rules**

- **Real Person** means a provider passed a selfie liveness check. It does not establish a legal name or age.
- **ID Verified** means the provider passed document and selfie comparison. Store only the decision, minimal eligibility result, expiry and opaque reference. Never receive raw ID images.
- **Community Vouched** means either a valid partner registration credential or two distinct active members with current liveness or ID badges vouched. Explain the route without naming a partner. A reusable public QR starts registration only. Require a separate single-use partner token for a QR-based badge to limit forwarding. Neither route proves membership. Recompute after withdrawal, expiry or fraud.
- **Proposed perk rule.** Any active optional badge unlocks Share Date and the ability to initiate video for free. A matched recipient may accept without a badge. Keep the safety checklist, reporting, blocking and ordinary chat free to everyone. Review whether to open Share Date to all at pilot launch.

**Privacy contract**

1. Separate public denomination from optional private congregation. Select a canonical entry in a private picker with local search. No public congregation field. Screen prompts, photos, captions and visible text for specific names, addresses and contact details before publication. Hold ambiguous content for review.
2. The isolated privacy service encrypts canonical IDs with randomized authenticated encryption and managed envelope keys. Compare decrypted IDs only in protected memory for bounded candidate batches. No plaintext indexes, analytics, request bodies in logs, traces, caches, exports to staff or partner joins. Disable replay and body capture at every hop. Encrypt backups and rotate keys with versioned rewrapping.
3. If both supplied the same entry and **either** switch is on, exclude both directions before ranking, boosts, incoming likes, profile access and new matches. Recheck before sending push. Fail closed on service errors. Return generic unavailable responses. Do not explain individual exclusions.
4. Missing or inaccurate declarations cannot be matched. Show “On · select your congregation to activate hiding” when missing. Never infer from QR, denomination or location. Changes apply immediately to new discovery. Warn that existing conversations remain until unmatch or block. Rate-limit edits to deter probing.
5. Partner credentials use a separate redemption service. Strip referral parameters before analytics. Retain only a spent random token digest and generic outcome, with no person-to-partner mapping. Never share congregation in a date summary.
6. Share Date previews first name, age, approved thumbnail, meeting time and public venue. Use the device share sheet to send an expiring random link to a trusted contact after confirmation. Store only a token digest, encrypt the snapshot, avoid address-book upload, suppress unfurls and require explicit reveal. Revoke on block, unmatch or request. Expire 12 hours after the date, maximum 72 hours from issue. Explain that recipients can copy information.

## 3. Pilot architecture and monthly budget

**Fixed ceiling — US$20/month.** One Vercel Pro seat and Supabase Free. No directly provisioned AWS services, dedicated servers, paid database or always-on workers. Managed providers may use their own cloud subprocessors. Review their locations, processing terms and retention before accepting real member data.

### Request and data flow

- **Web and mobile.** Supported [Next.js App Router LTS](https://nextjs.org/support-policy), TypeScript, Tailwind and shadcn/ui on Vercel Pro. Expo React Native shares schemas and calls the same stateless Route Handlers. Keep personalized responses out of CDN caches. Use Cloudflare Turnstile for suspicious onboarding.
- **Data and access.** Supabase Postgres with PostGIS for coarse geography, Prisma through a transaction pooler for ordinary queries and parameterized spatial queries. Use restricted roles, row-level security, database uniqueness and atomic rate counters. Keep privileged keys off clients. Supabase Auth handles email, phone OTP, Google, Apple and MFA. Validate session, issuer, audience, expiry and both contact proofs. Require fresh proof for account linking. Configure Resend SMTP and a metered SMS provider. Email confirmation does not replace phone proof.
- **Storage boundaries.** Supabase Storage holds only private non-media assets such as safety guides. Cloudflare R2 Standard holds all user images in separate private quarantine and approved buckets. Direct signed transfer avoids routing image bytes through Vercel on every view. No second media copy in Supabase.
- **Chat and notifications.** Persist messages and an outbox row together. Supabase Realtime private channels deliver opaque change notices. Fetch content through authorized REST reads. Use Vercel Functions for immediate dispatch after commit and authenticated Cron every minute for recovery. Lease small batches in Postgres, deduplicate by event ID, retry with backoff and alert on stale or dead-letter jobs. Recheck blocks and privacy before APNs/FCM dispatch. Resend handles transactional email. Consider Railway only after measured backlog persists despite tuning.
- **Calls.** LiveKit Cloud with consent, short-lived room grants and no recording. Track participant minutes and downstream GB. Stop admitting new rooms before either cap. Daily.co is a fallback after testing grants, revocation, provider terms and available quota. Never silently migrate active calls.
- **Trust and billing.** Hosted Persona or Veriff only under written completion-only terms with no minimum, no charge for abandoned attempts and no raw ID return. Verify signed callbacks, retain minimal outcomes and keep signup independent of provider availability. Stripe Checkout and portal on web, signed events and idempotent entitlements. PostHog Free receives allowlisted pseudonymous events only. Disable replay, autocapture, sensitive properties, URL parameters and raw IP retention.

### Isolated privacy service and failure behavior

Use a dedicated Supabase Edge Function with a private schema and narrowly scoped database role. Only the function can decrypt affiliation. Give the API no access to plaintext or keys. Use function-specific key custody, not project-wide secrets accessible to unrelated functions. If that boundary cannot be demonstrated, choose an isolated Vercel project under the same paid team, then a small Railway service only with budget approval. Shared database administrators and deployment operators remain privileged. Audit grants, restrict deployment rights and test cross-function access.

The private picker sends declarations directly to the authenticated function. For discovery the API submits a signed, expiring viewer-bound batch of candidate IDs. Return only permitted IDs. Never expose comparison reasons or a public comparison oracle. Verify session, request binding, complete response and affiliation versions before release. Recheck current versions within the match transaction. Invalidate pending results on preference changes.

**Cold starts.** Show a neutral loading state, allow 1.5 seconds per check and retry one transient failure with jitter within a 3.5-second overall deadline. These are initial targets to test. Never cache an allow decision across requests. On timeout, incomplete batch, missing key, stale version or database error, return 503 with Retry-After and no cards, counts, likes or matches. Defer related pushes. Distinguish a confirmed absent declaration from an unreadable record. No bypass for paid users. Existing matches still require live authorization and block checks.

**Free-plan outage.** [Supabase Free](https://supabase.com/pricing) may pause after one week of inactivity. A paused project can also disable auth, chat, storage and safety writes. Show a static status page and independent safety contact, never acknowledge an unsaved report or block. Alert the operator, restore the project, verify keys, policies, block enforcement and same-church exclusions, then resume dispatch. Keep encrypted recovery exports and rehearse restores. Monitor database growth, egress, peak connections and function usage. **Request Pro only when pausing or limits actually obstruct the pilot.** Approval would raise fixed spend to $45/month. No automatic upgrade.

### Media pipeline

Issue five-minute upload grants with size bounds. Workers validate signatures and decoded dimensions, safely re-encode, strip EXIF and scan the submitted image with Hive before releasing derivatives. Review visible text for congregation or contact disclosures separately. Hold uncertain items and all failed scans. Grant short-lived reads only for authorized approved objects. Follow [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html). Bound decode work and concurrency to serverless memory and duration limits. Delete rejected or processed originals promptly except restricted incident holds.

General visual moderation does not establish CSAM clearance. Require a separately approved known-image matching route such as [PhotoDNA](https://www.microsoft.com/en-us/photodna), specialist escalation for novel material and confirmed provider access before enabling uploads. Additional scans, OCR and review costs require separate validation.

### Monthly pilot estimate

USD before tax unless indicated. Both columns assume 10,000 new images, 50,000 chat messages, one seat and one successful phone verification per new user in the signup month. These are estimates, not spending caps. Links point to provider pricing.

| Service | 100 users | 1,000 users | Assumptions and thresholds |
|---|---:|---:|---|
| [Vercel Pro](https://vercel.com/pricing) | $20 | $20 | Web, API, Cron and workers within included usage. Alert on credit consumption and configure spend controls. |
| [Supabase Free](https://supabase.com/pricing) | $0 | $0 | Postgres, PostGIS, Auth, Storage, Realtime and Edge. Watch 500 MB DB, 5 GB uncached egress, 500k Edge invocations and 2M Realtime messages. 50k sends at two deliveries each imply about 100k deliveries before presence and retries. |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | $0 | $0 | 10 GB-month, 1M Class A and 10M Class B operations free, internet egress free. At 500 KB combined derivatives per image, one cohort adds 5 GB. Retained cohorts and quarantine accumulate. |
| [Hive Image Moderation](https://thehive.ai/pricing) | $30 | $30 | $3/1,000 requests or $0.003/image for one request per upload. No recurring free quota verified, budget zero free scans. A second full pass adds $30. Confirm prepaid terms before launch. |
| [PostHog Free](https://posthog.com/pricing) | $0 | $0 | Cap collection within free product analytics allocation. No per-message content or replay. |
| [LiveKit Build](https://livekit.io/pricing) | $0 | $0 | 5,000 WebRTC participant-minutes, up to 2,500 two-person minutes, 50 GB downstream and 100 concurrent participants. Daily standby unused. |
| [Resend Free](https://resend.com/pricing) | $0 | $0 | 3,000/month and 100/day. Two emails per signup yield 200–2,000 if evenly spread. Alert at 80/day or 2,400/month. Stagger QR campaigns and reserve recovery capacity. Flag any forecast excess before paying. |
| [Twilio Verify example](https://www.twilio.com/en-us/verify/pricing) | $5 + SMS | $50 + SMS | $0.05/success plus destination and carrier charges per attempted SMS. Confirm Canadian rates and Supabase integration before selection. Repeat logins add usage. |
| [Persona](https://withpersona.com/pricing) or [Veriff](https://www.veriff.com/pricing) | V | V | V = completed checks by type × contracted rates, summed. No qualifying rate assumed. Veriff lists a $49 monthly minimum, so its standard plan is excluded. Obtain compliant terms before enabling paid checks. |
| [Stripe Canada](https://stripe.com/en-ca/pricing) | P | P | No fixed fee assumed. P includes 2.9% + CA$0.30 per domestic card payment plus applicable Billing, international or FX fees, converted to USD. |
| Turnstile, push, separate workers | $0 | $0 | Existing credentials, free delivery and no Railway deployment. [Railway](https://railway.com/pricing) would add about $5/month minimum, taking fixed spend to at least $25. |
| **Fixed total** | **$20** | **$20** | Only Vercel Pro approved. |
| **Modeled total including usage** | **$55 + extras** | **$100 + extras** | Extras = SMS delivery attempts + V + P + separately priced safety screening and any overages. |

With no new OTPs, paid checks or transactions, the modeled base at 10k image scans is **$50/month** before extras. The $20 ceiling covers fixed hosting only. Staffing, domains and app-store enrollment are outside this service estimate. Reforecast weekly using actual retained bytes, scan attempts, OTP retries and connection fan-out.

**Ranking.** Apply eligibility, blocks, privacy and mutual preferences first. Rank by compatible intents, interests, coarse distance and freshness. Give capped bonuses for current badges and boosts. Reserve exposure for new and unbadged profiles. Server computes rolling unique reports per conversation, first-message response rate, account age, matches reaching two-way exchange per match and photo pass rate. Smooth small samples toward cohort averages. Use engagement for relevance only. Corroborated safety indicators drive review. Never punish declining a conversation.

**Lifecycle.** On deletion remove visibility, revoke sessions, grants and shares immediately. Purge live personal data within a proposed 30 days, with separately restricted incident holds and documented backup expiry. Erase removed affiliations immediately from live storage. Test restore and deletion replay before pilot.

## 4. Logical data model

Each line gives the parent, cardinality, child and relationship. Supporting tables for delivery and moderation are included. Offline events are deferred.

~~~mermaid
erDiagram
  users ||--o| profiles : owns
  denominations ||--o{ profiles : classifies
  users ||--o| church_affiliations : privately_declares
  profiles ||--o{ photos : displays
  profiles ||--o{ profile_intents : selects
  intents ||--o{ profile_intents : defines
  profiles ||--o{ profile_interests : selects
  interests ||--o{ profile_interests : defines
  users ||--o{ verifications : completes
  users ||--o{ vouches : gives
  users ||--o{ vouches : receives
  users ||--o{ likes : sends
  users ||--o{ likes : receives
  users ||--o{ matches : member_a
  users ||--o{ matches : member_b
  matches ||--|| conversations : opens
  conversations ||--o{ messages : contains
  users ||--o{ messages : authors
  media ||--o| messages : attaches
  media ||--o| photos : supplies
  media ||--o{ moderation_reviews : undergoes
  conversations ||--o{ calls : hosts
  users ||--o{ reports : files
  users ||--o{ reports : subject
  reports ||--o{ staff_actions : reviewed_by
  users ||--o{ blocks : initiates
  users ||--o{ blocks : receives
  users ||--o{ subscriptions : holds
  users ||--o{ boosts : buys
  matches ||--o{ share_date_records : permits
  users ||--o{ share_date_records : creates
  matches ||--o{ meet_feedback : receives
  users ||--o{ notifications : receives
  users ||--o{ devices : registers
  users ||--o{ behavioral_scores : assessed
~~~

| Records | Essential fields and constraints |
|---|---|
| users, profiles | UUID, unique auth subject, state, private DOB, confirmed timestamps, hide flag default true, consent version. Profile keyed by user, display name, gender, preferences, denomination FK, prompt answers, coarse geography, public city, publication time. Derive age. |
| church_affiliations | Separate store with opaque user key, ciphertext, nonce, wrapped key, key version. Logical relation only. No public joins. |
| Taxonomies and photos | Stable unique slugs, localized labels, unique profile/choice pairs. Photos reference owner and approved media, unique display order per profile. |
| verifications, vouches | User, type (phone/email/liveness/ID/community), nullable badge, status, provider reference, timestamps, expiry. Unique active voucher/recipient pair, prohibit self-vouch. |
| likes, blocks | Unique directed actor/target pairs per table. Likes store like or pass and time. Block overrides all prior actions. |
| matches, conversations | Unique ordered member pair, state, timestamp. Lock pair when processing reciprocal likes. Unique match FK on conversation. Unmatch closes access and suppresses resurfacing. |
| messages, calls | Conversation FK, sender, unique sender/client request ID, encrypted text or media FK, moderation state, sent/read times. Calls store room reference, initiator, consent, state and end time. |
| media, moderation_reviews | Owner, purpose, private object key, digest, state, decision reason and review time. Recheck authorization on every grant. |
| reports, staff_actions, behavioral_scores | Reporter, subject, optional evidence reference, severity, state. Append-only staff ID, reason, decision and time. Versioned score factors, sample counts, window and computed time. |
| subscriptions, boosts | Provider reference, plan, state, validity, boost credits and activation interval. Deduplicate provider event IDs. |
| share_date_records, meet_feedback | Creator and match FKs, encrypted snapshot, token digest, expiry and revocation. One private yes/no/skip response per member per match. |
| notifications, devices | User, type, opaque resource reference, delivery state, deduplication key. Encrypted push token, platform, preferences and revocation. |

## 5. MVP API contract

REST under **/v1**. Each listed method/path is a separate operation with the row's limit applied independently. Limits are proposed rolling ceilings per minute unless marked h or d. Apply stricter provider limits where applicable. Return 429 with Retry-After. Use opaque IDs, cursor pages of at most 20, idempotency keys for writes and generic 404 for inaccessible objects.

**Access key** — P public per IP with bot controls, C challenge-bound per challenge and IP, S signed-in per user including incomplete onboarding, A active adult with confirmed contacts, M active match participant, B active optional badge, $ paid entitlement, R staff with MFA and role scope, W signed provider event per integration with freshness and replay checks, T valid share token per token and IP. Plus means both. S recovery, reports and appeals remain available during restrictions. Enforce ownership and target eligibility on every operation.

| Method and path | Access | Limit |
|---|---|---:|
| POST /auth/email/start, POST /auth/phone/start | P or S | 5/h per destination, 20/h per IP |
| POST /auth/email/confirm, POST /auth/phone/confirm | C | 5/10 min |
| GET /auth/oauth/{google-or-apple}/start | P | 20 |
| GET /auth/oauth/{google-or-apple}/callback, POST /auth/oauth/{google-or-apple}/callback | C with state and PKCE | 10 |
| POST /auth/refresh | C refresh token | 30 |
| POST /auth/logout, POST /auth/logout-all | S | 10 |
| POST /auth/mfa/enroll, POST /auth/mfa/confirm, DELETE /auth/mfa | S with recent proof | 5/h |
| POST /auth/recovery | P | 3/h per destination |
| POST /auth/recovery/confirm | C | 5/h |
| GET /me, GET /catalog, GET /me/profile | S | 60 |
| PUT /me/eligibility, POST /me/activate | S | 5/h |
| PATCH /me/profile, PUT /me/preferences, PATCH /me/visibility | S | 20/h |
| GET /privacy/directory | S | 3/h |
| PUT /me/affiliation | S | 2/30 days |
| DELETE /me/affiliation, PATCH /me/hide-church | S | 10/h |
| DELETE /me | S with recent proof | 2/d |
| POST /media/uploads, POST /media/{id}/complete | S for profile or M for chat | 30/h |
| GET /media/{id}/status, GET /media/{id}/grant | S with object scope | 120 |
| POST /me/photos, PUT /me/photos/order, DELETE /me/photos/{id} | S | 20/h |
| GET /me/verifications | S | 30 |
| POST /verifications/liveness, POST /verifications/id | S | 3/d |
| POST /registration/redeem | S | 5/h |
| POST /vouch-invites | A | 5/d |
| POST /vouches | A with eligible badge and invite | 3/d |
| DELETE /vouches/{id} | A owner | 10/h |
| GET /discovery, GET /profiles/{id} | A with eligible candidate or match | 30 |
| POST /likes, POST /passes | A | 30 |
| GET /likes/incoming | A+$ | 20 |
| GET /matches, GET /matches/{id}, GET /conversations | A scoped to own records | 60 |
| DELETE /matches/{id}, PUT /matches/{id}/meet-feedback | M | 20/h |
| GET /conversations/{id}/messages | M | 60 |
| POST /conversations/{id}/messages | M | 40 |
| PUT /conversations/{id}/read | M | 60 |
| POST /conversations/{id}/calls | M+B | 6/h |
| POST /calls/{id}/accept, POST /calls/{id}/decline, POST /calls/{id}/end, POST /calls/{id}/token | M with call state check | 10 |
| POST /matches/{id}/shares | M+B | 5/d |
| GET /me/shares, DELETE /me/shares/{id} | S owner | 30 |
| POST /shares/reveal | T in body | 5/h |
| GET /safety | P | 60 |
| POST /reports | S including former matches | 30/h |
| GET /blocks, PUT /blocks/{userId}, DELETE /blocks/{userId} | S | 60 |
| POST /appeals | S | 3/d |
| PUT /devices/{id}, DELETE /devices/{id}, PATCH /me/notifications | S | 20/h |
| GET /notifications, PATCH /notifications/{id} | S | 60 |
| GET /me/entitlements | A | 30 |
| POST /billing/checkout, POST /billing/portal, POST /boosts/activate | A with applicable ownership or credit | 10/h |
| POST /webhooks/stripe, POST /webhooks/identity, POST /webhooks/moderation, POST /webhooks/video | W | 600 |
| GET /admin/queue, GET /admin/cases/{id}, GET /admin/users/{id}/risk | R reviewer | 60 |
| POST /admin/cases/{id}/claim, POST /admin/cases/{id}/decision | R assigned scope | 30 |
| POST /admin/users/{id}/suspend, POST /admin/users/{id}/restore, POST /admin/verifications/{id}/revoke | R supervisor | 20 |
| GET /admin/audit | R auditor | 30 |

### Hosting and transport notes

All application REST operations above run as Vercel App Router Route Handlers except GET /privacy/directory, PUT /me/affiliation, DELETE /me/affiliation and PATCH /me/hide-church, which use the isolated privacy function directly under the same logical version. Serve the picker privately. Bind mutations to the authenticated subject and suppress payload logs. Apply limits atomically across instances in Postgres. Keep service credentials server-side. Use the Node runtime for webhook signature checks and bounded image processing. Never rely on local process memory for queues or quotas.

| Additional operation | Access | Proposed ceiling |
|---|---|---:|
| POST /internal/privacy/check | Signed API or worker identity, viewer-bound, Edge Function only | 120/min per viewer, 50 candidates per batch |
| GET /internal/cron/outbox | Vercel Cron bearer secret, single database lease | 2/min per project |
| Supabase Realtime private channel subscription | A for own notices, M for conversation notices, JWT and RLS | 10 connections/min per account and 30 joins/min target, subject to provider enforcement |

Clients connect directly to Supabase Realtime. No persistent socket server runs on Vercel. Disable public channels and client broadcasts. Issue short-lived grants, enforce channel policies and send only opaque invalidations. Stop publishing to closed channels and rotate channels on membership changes. Treat provider connection limits separately from REST throttles. Recover missed events by cursor, use backoff on reconnect and never fall back to public delivery. All durable writes use REST. On privacy failure apply section 3 before returning results, issuing candidate media grants or committing likes. 

Read status is returned only to paid viewers when both consent. Free likes have a proposed 25/day allowance. Paid removes that allowance while retaining velocity limits. Report overflow offers a separate safety contact. Share links carry secrets in the fragment, never the path or query. Provider-hosted pages, private queues and signed storage transfers are outside the application API.

## 6. Threat model

| Abuse vector | Prevention and detection | Intervention |
|---|---|---|
| Catfishing | Approved face photo, duplicate-image signals, optional liveness, badge scope, independent vouches and impersonation reports | Hold suspicious edits, review evidence, revoke fraudulent badges and permit appeal |
| Harassment | Mutual consent, message and call limits, immediate block, report after unmatch, repeated unwanted-contact signals | Terminate rooms, hide both profiles, preserve restricted evidence and escalate credible threats |
| Underage participation | Adult gate before publication, restrict DOB changes, flag conflicting age claims and user reports. Liveness alone proves no age | Immediately restrict suspected minors pending specialist review. Offer non-ID review and remove confirmed minors |
| Scams and bots | Turnstile, OTP throttles, repeated scripts, suspicious money requests, outbound velocity and coordinated vouch patterns | Warn recipients, throttle senders and temporarily suspend corroborated bursts for review |
| Doxxing | Coarse geography, distance bands, EXIF removal, screen public text and images, hide affiliations, suppress small-group counts | Remove disclosures, revoke media and share access, investigate exposure and notify affected users as appropriate |
| Non-consensual imagery | Moderate profile and chat images before delivery, blur incoming media until accepted, known-abuse hash screening and private reports | Quarantine, prevent redistribution, restrict evidence to specialists and follow approved child-safety escalation procedures |
| Payment fraud | Hosted checkout, velocity checks, signed deduplicated events, server-side price and account binding | Freeze disputed benefits, reconcile ledger and review chargebacks |
| Ban evasion | Short-lived pseudonymous device fingerprints where approved, account and network patterns, reused media and behavior. Shared devices alone never justify bans | Rate-limit linked attempts, require human review of corroborating signals and allow appeal |

**Operational checks before pilot**

- Simulate a burst of three independent credible reports within an hour. Temporarily suspend discovery and outbound contact pending priority review. Deduplicate coordinated reports, preserve appeal access and audit reinstatement. Calibrate before wider rollout.
- Test same-congregation pairs with each switch combination, missing entries, provider outages, cached cards, incoming likes and boosts. Inspect telemetry and staff screens for leakage.
- Run signup through every provider without ID, then like concurrently, exchange messages and block during a call. Verify one match, one conversation and immediate access revocation.
- Exercise moderation failures, expired share links, duplicate billing callbacks and deleted-account recovery from backup. Require named safety coverage, incident playbooks and Canadian privacy, age-assurance and reporting review before launch.

**Approval checkpoint.** Confirm the single-use partner credential, badge-based perks, free versus paid filter boundaries and proposed pilot thresholds. Phase 0 ends here.

