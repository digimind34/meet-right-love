// Disposable loopback database only. Exercises production service functions after authentication.
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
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
type PlanNode = {
  "Node Type"?: string;
  "Index Name"?: string;
  "Actual Total Time"?: number;
  "Actual Rows"?: number;
  "Actual Loops"?: number;
  Plans?: PlanNode[];
};
function planNodes(node: unknown, output: string[] = []): string[] {
  if (!node || typeof node !== "object") return output;
  const plan = node as PlanNode;
  if (plan["Node Type"])
    output.push(
      `${plan["Node Type"]}${plan["Index Name"] ? ` [${plan["Index Name"]}]` : ""} actual=${plan["Actual Total Time"]}ms rows=${plan["Actual Rows"]} loops=${plan["Actual Loops"]}`,
    );
  for (const child of plan.Plans || []) planNodes(child, output);
  return output;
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
    // Feed imports the shared web Prisma client, so configure its disposable
    // role before loading the query builder for EXPLAIN.
    Object.assign(process.env, {
      DATABASE_URL: login("web", 6),
      MEMBER_DATABASE_URL: login("member", 48),
    });
    const { candidateQuery } = await import("../apps/web/feed");
    const benchmarkFilters = {
      intent: "Dating",
      denomination: "Anglican",
      min: 18,
      max: 119,
      distance: 300,
      size: 10,
    };
    const explain = await seed.$queryRaw<
      { "QUERY PLAN": { Plan?: PlanNode }[] }[]
    >(
      Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${candidateQuery(ids[0], benchmarkFilters)}`,
    );
    const explainPlan = explain[0]?.["QUERY PLAN"]?.[0]?.Plan;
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
      const candidateSql: number[] = [],
        cardPrivacyPipeline: number[] = [],
        privacyBatch: number[] = [];
      const first = await members().$queryRaw(
        candidateQuery(ids[0], benchmarkFilters),
      );
      for (let i = 0; i < 30; i++) {
        let t = performance.now();
        const rows = await members().$queryRaw(
          candidateQuery(ids[0], benchmarkFilters),
        );
        candidateSql.push(Math.round(performance.now() - t));
        t = performance.now();
        await social(ids[0], "browse", benchmarkFilters);
        cardPrivacyPipeline.push(Math.round(performance.now() - t));
        t = performance.now();
        await privacy(ids[0], {
          op: "filter",
          hide: true,
          targets: (first as { id: string }[]).map(({ id }) => ({
            id,
            hideChurch: true,
          })),
        });
        privacyBatch.push(Math.round(performance.now() - t));
        assert(rows.length > 0);
      }
      const candidateConcurrent: number[] = [],
        candidateConcurrentFailures: number[] = [],
        candidateConcurrentErrors: Record<string, number> = {};
      await Promise.all(
        Array.from({ length: 500 }, async () => {
          const t = performance.now();
          try {
            await members().$queryRaw(candidateQuery(ids[0], benchmarkFilters));
            candidateConcurrent.push(Math.round(performance.now() - t));
          } catch (error) {
            candidateConcurrentFailures.push(Math.round(performance.now() - t));
            const code = String((error as { code?: string }).code || "failed");
            candidateConcurrentErrors[code] =
              (candidateConcurrentErrors[code] || 0) + 1;
          }
        }),
      );
      const privacyConcurrent: number[] = [],
        privacyConcurrentFailures: number[] = [],
        privacyConcurrentErrors: Record<string, number> = {};
      await Promise.all(
        Array.from({ length: 500 }, async () => {
          const t = performance.now();
          try {
            await privacy(ids[0], {
              op: "filter",
              hide: true,
              targets: (first as { id: string }[]).map(({ id }) => ({
                id,
                hideChurch: true,
              })),
            });
            privacyConcurrent.push(Math.round(performance.now() - t));
          } catch (error) {
            privacyConcurrentFailures.push(Math.round(performance.now() - t));
            const code = String((error as { code?: string }).code || "failed");
            privacyConcurrentErrors[code] =
              (privacyConcurrentErrors[code] || 0) + 1;
          }
        }),
      );
      const chat: number[] = [],
        browse: number[] = [],
        failureDurations: number[] = [];
      let poolTimeoutResponses = 0;
      const failures: Record<string, number> = {};
      const start = performance.now();
      await Promise.all([members().$disconnect(), db.$disconnect()]);
      const fixture = mkdtempSync(join(tmpdir(), "mrl-load6-"));
      const idsFile = join(fixture, "ids.json");
      writeFileSync(idsFile, JSON.stringify(ids));
      try {
        const workerCount = 8,
          callsPerWorker = 125;
        const children = Array.from({ length: workerCount }, (_, worker) => {
          const child = spawn(
            process.execPath,
            ["--import", "tsx", "scripts/load6-worker.ts"],
            {
              env: {
                ...process.env,
                LOAD_IDS_FILE: idsFile,
                LOAD_START: String(worker * callsPerWorker),
                LOAD_COUNT: String(callsPerWorker),
                DATABASE_URL: login("web", 2),
                MEMBER_DATABASE_URL: login("member", 4),
              },
              stdio: ["ignore", "pipe", "pipe"],
            },
          );
          let stdout = "",
            stderr = "";
          child.stdout.on("data", (chunk) => (stdout += chunk));
          child.stderr.on("data", (chunk) => (stderr += chunk));
          return new Promise<{ stdout: string; stderr: string; code: number }>(
            (resolve) =>
              child.on("close", (code) =>
                resolve({ stdout, stderr, code: code ?? 1 }),
              ),
          );
        });
        const results = await Promise.all(children);
        for (const result of results) {
          if (result.code !== 0)
            throw Error("Load worker failed: " + result.stderr.slice(-400));
          const data = JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)!);
          chat.push(...data.chat);
          browse.push(...data.discovery);
          failureDurations.push(...data.failureDurations);
          poolTimeoutResponses += data.mapped503;
          for (const [kind, count] of Object.entries(data.failures))
            failures[kind] = (failures[kind] || 0) + Number(count);
        }
      } finally {
        rmSync(fixture, { recursive: true, force: true });
      }
      console.log(
        JSON.stringify({
          concurrent: 1000,
          topology:
            "8 worker processes x 125 requests; member pool 4 and web pool 2 per worker; 48 aggregate app connections",
          profiles: ids.length,
          discoverySerial: stats(serialDiscovery),
          chatSerial: stats(serialChat),
          candidateSql: stats(candidateSql),
          cardPrivacyPipeline: stats(cardPrivacyPipeline),
          privacyBatch: stats(privacyBatch),
          candidateConcurrent500: candidateConcurrent.length
            ? stats(candidateConcurrent)
            : undefined,
          candidateConcurrentFailures: candidateConcurrentFailures.length
            ? stats(candidateConcurrentFailures)
            : undefined,
          candidateConcurrentErrors,
          privacyConcurrent500: privacyConcurrent.length
            ? stats(privacyConcurrent)
            : undefined,
          privacyConcurrentFailures: privacyConcurrentFailures.length
            ? stats(privacyConcurrentFailures)
            : undefined,
          privacyConcurrentErrors,
          explain: planNodes(explainPlan),
          elapsedMs: Math.round(performance.now() - start),
          chat: stats(chat),
          discovery: stats(browse),
          failedOperationWait: failureDurations.length
            ? stats(failureDurations)
            : undefined,
          poolTimeoutResponses,
          failures,
          persisted: await seed.message.count(),
        }),
      );
      assert.equal(chat.length + browse.length + failureDurations.length, 1000);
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
