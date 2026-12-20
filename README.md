# Meet Right Love • Phase 1

The website is the functional sign-in client. The Expo workspace is a mobile shell with shared theme tokens. Dashboard access confirms contact proofs and any enrolled MFA. Profiles stay unpublished pending age and profile onboarding. No discovery, billing or media processing runs in this phase.

## Local development

Use Node 24, npm, Docker Desktop and the Supabase CLI. From the repository root run the following in a trusted local environment. The checked-in Supabase configuration is for local use only. It contains a fictional test phone and code. Never deploy those settings. Keep Docker's published development ports behind the host firewall.

~~~sh
npm ci
npm run generate
npx supabase start -x studio,postgres-meta,storage-api,imgproxy,realtime,edge-runtime,logflare,vector,supavisor
~~~

Copy apps/web/.env.example to apps/web/.env.local. Set SUPABASE_URL and SUPABASE_KEY to the local API URL and anonymous or publishable key from supabase status. Use http://127.0.0.1:3000 for APP_URL and a random secret for RATE_SECRET. Set DATABASE_URL in both the shell and the local file to the local CLI Postgres URL. Never use a service-role key for the auth client.

~~~sh
npm run migrate
npm run seed
npm run dev
~~~

Open http://127.0.0.1:3000. Mailpit is at http://127.0.0.1:54324. Use +14165550123 with local code 123456 once per fresh test stack. Seed is idempotent and creates 50 fictional application profiles without login credentials. Run npm run start -w mobile, or run npx expo start from apps/mobile.

## Checks

Run npm run lint, npm run typecheck, npm test and npm run build. With a fresh local stack and the web app running, run npx playwright test tests/auth.spec.ts. Windows uses Edge. Other hosts need Playwright Chromium. The test claims the single test phone. Use a fresh disposable stack for repeat runs. The database health probe is GET /api/health. It does not verify the delivery providers.

## Delivery

GitHub Actions checks PRs and main using a disposable PostGIS service. Browser testing is separate. For hosted delivery create protected preview and production environments with independent MIGRATION_DATABASE_URL, VERCEL_TOKEN, VERCEL_ORG_ID and VERCEL_PROJECT_ID secrets. Require approval for changes to privileged workflows. Never expose production credentials to PRs. Use dedicated preview data. Configure the Vercel project for the repository root and the build settings in vercel.json. Disable duplicate automatic Git deployments so migrations run first. Set DEPLOY_ENABLED=true only when both environments are configured. The health probe requires access through deployment protection. Configure a narrowly scoped bypass if protection is enabled.

Set each environment's runtime variables per apps/web/.env.example. Use a restricted database role with only the User and RateBucket privileges needed by the web runtime. Use a migration role for schema changes only. Keep the congregation table inaccessible to web runtime roles. Use a pooled URL for web requests. Set APP_URL for production and leave it unset on previews to use VERCEL_URL. Allowlist exact callback URLs including the recovery query string in Supabase. Enable email confirmation, Resend SMTP, phone confirmation with a metered SMS provider, TOTP MFA, Google and Apple provider credentials. Set provider-side abuse limits as well as app limits. The app uses 10-minute database windows of 30 requests per IP/action and six per subject/action. Purge expired RateBucket rows daily. Verify ingress supplies trusted client IPs and enforce provider OTP caps before launch.

Sentry and PostHog are opt-in through environment variables. Sentry emits generic server error notifications. Keep request bodies, query strings, OTPs, identifiers and tokens out of logs. Review dependency advisories before exposure. See [pilot operations](RUNBOOK.md).

