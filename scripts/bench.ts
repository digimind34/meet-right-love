import { Prisma, PrismaClient } from "@prisma/client";
import { candidateQuery, filters } from "../apps/web/feed";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
const db = new PrismaClient();
async function main() {
  if (
    process.env.DATABASE_URL !==
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
  )
    throw Error("Local benchmark only");
  const rollback = new Error("rollback");
  try {
    await db.$transaction(
      async (t) => {
        const id = randomUUID(),
          tag = randomUUID(),
          den = randomUUID();
        await t.$executeRaw`INSERT INTO "Denomination" (id,slug) VALUES(${den}::uuid,${tag})`;
        await t.$executeRaw`INSERT INTO "User"(id,"authId",status,dob) SELECT CASE WHEN n=0 THEN ${id}::uuid ELSE gen_random_uuid() END,${tag}||n::text,'active','1995-01-01'::date FROM generate_series(0,10000) n`;
        await t.$executeRaw`INSERT INTO "Profile" (id,"userId","displayName",gender,preferences,city,"denominationId",prompts,"publishedAt") SELECT gen_random_uuid(),id,'Test','Man','{}','Toronto',${den}::uuid,'[]',now() FROM "User" WHERE "authId" LIKE ${tag + "%"}`;
        const goal = await t.intent.upsert({
          where: { slug: "Open to relocate" },
          create: { slug: "Open to relocate" },
          update: {},
        });
        await t.$executeRaw`INSERT INTO "ProfileIntent"(id,"profileId","intentId") SELECT gen_random_uuid(),id,${goal.id}::uuid FROM "Profile" WHERE "denominationId"=${den}::uuid`;
        await t.$executeRawUnsafe('ANALYZE "ProfileIntent"');
        await t.$executeRawUnsafe('ANALYZE "User"');
        await t.$executeRawUnsafe('ANALYZE "Profile"');
        if (process.env.EXPLAIN) {
          const plan = await t.$queryRaw(
            Prisma.sql`explain (analyze,buffers) ${candidateQuery(id, filters.parse({ distance: 30, min: 21, max: 50, gender: "Man", intent: "Open to relocate" }))}`,
          );
          console.log(JSON.stringify(plan));
          throw rollback;
        }
        const times: number[] = [];
        for (let i = 0; i < 21; i++) {
          const start = performance.now();
          const rows = await t.$queryRaw<unknown[]>(
            candidateQuery(
              id,
              filters.parse({
                distance: 30,
                min: 21,
                max: 50,
                gender: "Man",
                intent: "Open to relocate",
              }),
            ),
          );
          assert.equal(rows.length, 50);
          if (i > 0) times.push(Math.round(performance.now() - start));
        }
        times.sort((a, b) => a - b);
        console.log(
          "10k Toronto profiles, 20 warm candidate queries, ms",
          JSON.stringify({ p50: times[9], p95: times[18], max: times[19] }),
        );
        throw rollback;
      },
      { timeout: 120000 },
    );
  } catch (e) {
    if (e !== rollback) throw e;
  }
}
main().finally(() => db.$disconnect());
