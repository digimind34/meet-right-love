// Local bootstrap only. Never point this script at a network database.
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { parseEnv } from "node:util";
const ci =
  process.env.GITHUB_ACTIONS === "true" && process.argv.includes("--check");
const loadDb =
  process.argv.includes("--check") &&
  !ci &&
  /^mrl_load_[a-f0-9]{12}$/.test(process.env.LOCAL_LOAD_DB || "")
    ? process.env.LOCAL_LOAD_DB
    : null;
const local = ci
  ? {
      DATABASE_URL: process.env.DATABASE_URL,
      SUPABASE_URL: "http://127.0.0.1:54321",
    }
  : parseEnv(readFileSync("apps/web/.env.local", "utf8"));
const admin = ci
  ? "postgresql://postgres:local_ci@127.0.0.1:5432/postgres"
  : "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (
  local.DATABASE_URL !== admin ||
  local.SUPABASE_URL !== "http://127.0.0.1:54321"
)
  throw Error("Local Supabase only");
const file = ".env.dev-isolated";
if (!existsSync(file))
  writeFileSync(
    file,
    ["web", "member", "privacy", "master", "bridge", "chat", "partner"]
      .map((k) => k + "=" + randomBytes(32).toString("hex"))
      .join("\n"),
    { mode: 0o600, flag: "wx" },
  );
const keys = parseEnv(readFileSync(file, "utf8"));
const database = loadDb ? admin.replace(/postgres$/, loadDb) : admin;
const db = new PrismaClient({ datasourceUrl: database });
const roles = {
  web: ["User", "RateBucket"],
  member:
    "Purchase PaymentEvent Boost Profile Denomination Interest Intent ProfileInterest ProfileIntent Photo Media ModerationReview Verification Vouch PartnerRedemption Like Block Match Conversation Message Report Outbox Interaction Notification Device Call ShareDateRecord".split(
      " ",
    ),
  privacy: ["ChurchAffiliation"],
};
for (const [name, tables] of Object.entries(roles)) {
  const role = "mrl_" + name;
  if (!/^[a-f0-9]{64}$/.test(keys[name])) throw Error("Invalid local settings");
  await db.$executeRawUnsafe(
    `DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='${role}') THEN CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD '${keys[name]}'; END IF; END $$`,
  );
  for (const table of tables) {
    await db.$executeRawUnsafe(
      `GRANT SELECT,INSERT,UPDATE${["ProfileIntent", "ProfileInterest", "Photo", "ChurchAffiliation"].includes(table) ? ",DELETE" : ""} ON "${table}" TO ${role}`,
    );
    await db.$executeRawUnsafe(
      `DO $$ BEGIN CREATE POLICY ${role} ON "${table}" TO ${role} USING(true) WITH CHECK(true); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
  }
}
await db.$executeRawUnsafe(
  "GRANT EXECUTE ON FUNCTION public.purge_member(uuid) TO mrl_member",
);
await db.$executeRawUnsafe(
  'GRANT SELECT, INSERT ON "SafetyEvent" TO mrl_member',
);
await db.$executeRawUnsafe(
  `DO $$ BEGIN CREATE POLICY ops_member ON "SafetyEvent" TO mrl_member USING(true) WITH CHECK(true); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
);
await db.$executeRawUnsafe(
  'GRANT SELECT ON active_boost, member_age, "Subscription" TO mrl_member',
);
await db.$executeRawUnsafe(
  `DO $$ BEGIN CREATE POLICY member_paid ON "Subscription" FOR SELECT TO mrl_member USING(true); EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
);
await db.$disconnect();
const url = (k) =>
  database.replace(
    ci ? "postgres:local_ci" : "postgres:postgres",
    "mrl_" + k + ":" + keys[k],
  );
for (const k of ["web", "member"]) {
  const check = new PrismaClient({ datasourceUrl: url(k) });
  try {
    await check.$queryRawUnsafe('select 1 from "ChurchAffiliation" limit 1');
    throw Error("Privacy boundary failed");
  } catch (e) {
    if (e.meta?.code !== "42501") throw e;
    console.log(k, "ChurchAffiliation denied 42501");
  } finally {
    await check.$disconnect();
  }
}
if (process.argv.includes("--check")) process.exit(0);
const base = { ...process.env, PRIVACY_BRIDGE: keys.bridge };
const privacy = spawn(
  process.execPath,
  ["--import", "tsx", "apps/privacy/server.ts"],
  {
    env: {
      ...base,
      DATABASE_URL: url("privacy"),
      AFFILIATION_KEY: keys.master,
    },
    stdio: "inherit",
  },
);
const web = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    process.argv.includes("--built") ? "start" : "dev",
    "apps/web",
    "-H",
    "127.0.0.1",
    "-p",
    "3012",
  ],
  {
    env: {
      ...base,
      ...local,
      APP_URL: "http://127.0.0.1:3012",
      DATABASE_URL: url("web"),
      MEMBER_DATABASE_URL: url("member"),
      PRIVACY_URL: "http://127.0.0.1:4011",
      DEV_MEDIA_DIR: process.cwd() + "/.local-media",
      LOCAL_SIMULATION: "1",
      CHAT_KEY: keys.chat,
      LIVEKIT_URL: "ws://127.0.0.1:7880",
      LIVEKIT_API_KEY: "devkey",
      LIVEKIT_API_SECRET: "secret",
      PARTNER_KEY: keys.partner,
    },
    stdio: "inherit",
  },
);
web.on("exit", () => privacy.kill());
privacy.on("exit", () => web.kill());
