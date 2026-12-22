// Disposable loopback database only. Exercises production service functions after authentication.
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const root = "postgresql://postgres:postgres@127.0.0.1:54322/";
const dbName = "mrl_load_" + randomBytes(6).toString("hex");
const keys = parseEnv(readFileSync(".env.dev-isolated", "utf8"));
const admin = new PrismaClient({ datasourceUrl: root + "postgres" });
const seed = new PrismaClient({ datasourceUrl: root + dbName });
const login = (role: string, n: number) =>
  root.replace("postgres:postgres", "mrl_" + role + ":" + keys[role]) +
  dbName +
  "?pool_timeout=120&connection_limit=" +
  n;
function bootstrap(...args: string[]) {
  const r = spawnSync(process.execPath, args, {
    env: { ...process.env, DATABASE_URL: root + dbName, LOCAL_LOAD_DB: dbName },
    encoding: "utf8",
  });
  if (r.status !== 0)
    throw Error("Bootstrap " + args[0] + " failed " + r.stderr.slice(-220));
}
function stats(values: number[]) {
  values.sort((a, b) => a - b);
  return {
    success: values.length,
    p50: values[Math.ceil(values.length * 0.5) - 1],
    p95: values[Math.ceil(values.length * 0.95) - 1],
    max: values.at(-1),
  };
}
async function main() {
  if (process.env.VERCEL || process.env.GITHUB_ACTIONS)
    throw Error("local only");
  await admin.$executeRawUnsafe("CREATE DATABASE " + dbName);
  let service;
  try {
    bootstrap(
      "node_modules/prisma/build/index.js",
      "migrate",
      "deploy",
      "--schema",
      "packages/db/schema.prisma",
    );
    bootstrap("scripts/local.mjs", "--check");
    const ids = Array.from({ length: 10000 }, () => randomUUID());
    const den = await seed.denomination.create({ data: { slug: "Anglican" } }),
      intent = await seed.intent.create({ data: { slug: "Dating" } });
    await seed.user.createMany({
      data: ids.map((id) => ({
        id,
        authId: "load:" + id,
        status: "active",
        dob: new Date("1995-04-01"),
      })),
    });
    await seed.profile.createMany({
      data: ids.map((id) => ({
        id,
        userId: id,
        displayName: "Sample",
        gender: "Woman",
        city: "Toronto",
        preferences: {},
        prompts: [{ question: "Sunday", answer: "Music" }],
        publishedAt: new Date(),
        denominationId: den.id,
      })),
    });
    await seed.profileIntent.createMany({
      data: ids.map((id) => ({ profileId: id, intentId: intent.id })),
    });
    for (let position = 0; position < 2; position++) {
      const files = ids.map((ownerId) => ({
        id: randomUUID(),
        ownerId,
        objectKey: randomUUID(),
        purpose: "profile",
        state: "approved",
        digest: randomUUID(),
      }));
      await seed.media.createMany({ data: files });
      await seed.photo.createMany({
        data: files.map((f) => ({
          profileId: f.ownerId,
          mediaId: f.id,
          position,
        })),
      });
    }
    const matches = ids.slice(0, 250).map((id, i) => {
      const [memberA, memberB] = [id, ids[i + 250]].sort();
      return { id: randomUUID(), memberA, memberB };
    });
    await seed.match.createMany({ data: matches });
    await seed.conversation.createMany({
      data: matches.map((x) => ({ matchId: x.id })),
    });
    for (const table of [
      "User",
      "Profile",
      "ProfileIntent",
      "Media",
      "Photo",
      "Match",
    ])
      await seed.$executeRawUnsafe('ANALYZE "' + table + '"');
    const bridge = randomBytes(32).toString("hex");
    service = spawn(
      process.execPath,
      ["--import", "tsx", "apps/privacy/server.ts"],
      {
        env: {
          ...process.env,
          DATABASE_URL: login("privacy", 5),
          PRIVACY_BRIDGE: bridge,
          LOCAL_PRIVACY_PORT: "4016",
          AFFILIATION_KEY: randomBytes(32).toString("hex"),
        },
        stdio: "ignore",
      },
    );
    Object.assign(process.env, {
      DATABASE_URL: login("web", 6),
      MEMBER_DATABASE_URL: login("member", 48),
      PRIVACY_URL: "http://127.0.0.1:4016",
      PRIVACY_BRIDGE: bridge,
      CHAT_KEY: randomBytes(32).toString("hex"),
    });
    const { social } = await import("../apps/web/social");
    const { members, privacy } = await import("../apps/web/member");
    const { db } = await import("@mrl/db");
    try {
      await delay(1400);
      assert(!service.exitCode);
      await privacy(ids[0], { op: "save", text: "", name: "Sample group" });
      const serialDiscovery: number[] = [];
      for (const id of ids.slice(0, 100)) {
        const start = performance.now();
        const result = await social(id, "browse", {
          intent: "Dating",
          denomination: "Anglican",
        });
        assert("cards" in result && result.cards?.length);
        serialDiscovery.push(Math.round(performance.now() - start));
      }
      const serialChat: number[] = [];
      for (let i = 0; i < 100; i++) {
        const start = performance.now();
        const result = await social(ids[0], "chat", {
          target: ids[250],
          message: "Local delivery sample " + i,
        });
        assert("messages" in result && result.messages?.length);
        serialChat.push(Math.round(performance.now() - start));
      }
      const chat: number[] = [],
        browse: number[] = [],
        failures: Record<string, number> = {};
      const start = performance.now();
      await Promise.all(
        ids.slice(0, 1000).map(async (id, i) => {
          const writing = i < 500,
            t = performance.now();
          try {
            const res = await social(
              id,
              writing ? "chat" : "browse",
              writing
                ? {
                    target: ids[(i + 250) % 500],
                    message: "Hello from the load test",
                  }
                : { intent: "Dating", denomination: "Anglican" },
            );
            if (
              writing
                ? !("messages" in res && res.messages?.length)
                : !("cards" in res && res.cards?.length)
            )
              throw Error("empty");
            (writing ? chat : browse).push(Math.round(performance.now() - t));
          } catch (e) {
            const kind = String((e as { code?: string }).code || "failed");
            failures[kind] = (failures[kind] || 0) + 1;
          }
        }),
      );
      console.log(
        JSON.stringify({
          concurrent: 1000,
          profiles: ids.length,
          discoverySerial: stats(serialDiscovery),
          chatSerial: stats(serialChat),
          elapsedMs: Math.round(performance.now() - start),
          chat: stats(chat),
          discovery: stats(browse),
          failures,
          persisted: await seed.message.count(),
        }),
      );
      assert.equal(chat.length + browse.length, 1000);
    } finally {
      await Promise.all([members().$disconnect(), db.$disconnect()]);
    }
  } finally {
    service?.kill();
    await seed.$disconnect();
    await admin.$executeRawUnsafe("DROP DATABASE " + dbName + " WITH (FORCE)");
    await admin.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.code || e.message.slice(-200));
  process.exitCode = 1;
});
