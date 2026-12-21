import { Prisma } from "@prisma/client";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { members, details, eligible } from "./member";
import { valid } from "./verification";
import { denominations, intents, genders } from "@mrl/shared/profile";

export const filters = z.object({
  min: z.number().int().min(18).max(119).default(18),
  max: z.number().int().min(18).max(119).default(119),
  distance: z.number().min(1).max(300).default(300),
  gender: z.enum(genders).optional(),
  denomination: z.enum(denominations).optional(),
  intent: z.enum(intents).optional(),
  cursor: z.string().max(350).optional(),
  size: z.number().int().min(1).max(20).default(10),
});
type Candidate = { id: string; years: number; km: number; rank: number };
export function candidateQuery(
  id: string,
  f: z.infer<typeof filters>,
  after?: Candidate,
) {
  return Prisma.sql`
WITH viewer AS MATERIALIZED (select "userId",location from "Profile" where "userId"=${id}::uuid), ranked AS (
 SELECT p."userId" AS id, a.years,
 round(ST_Distance(p.location,me.location)/1000)::int km,
 CASE WHEN EXISTS(SELECT FROM "Verification" v WHERE v."userId"=p."userId" AND v.status='approved' AND v.badge IS NOT NULL AND (v."expiresAt" IS NULL OR v."expiresAt">now())) THEN 1 ELSE 0 END AS rank
 FROM viewer me JOIN "Profile" p ON p."userId"<>me."userId"
 JOIN LATERAL (SELECT years FROM member_age WHERE id=p."userId" OFFSET 0) a ON TRUE
 JOIN "Denomination" d ON d.id=p."denominationId"
 WHERE p."publishedAt" IS NOT NULL AND a.years BETWEEN ${f.min} AND ${f.max}
 AND ST_DWithin(p.location,me.location,${f.distance * 1000})
 ${f.gender ? Prisma.sql`AND p.gender=${f.gender}` : Prisma.empty}
 ${f.denomination ? Prisma.sql`AND d.slug=${f.denomination}` : Prisma.empty}
 ${f.intent ? Prisma.sql`AND EXISTS(SELECT FROM "ProfileIntent" pi JOIN "Intent" i ON pi."intentId"=i.id WHERE pi."profileId"=p.id AND i.slug=${f.intent})` : Prisma.empty}
 AND NOT EXISTS(SELECT FROM "Like" l WHERE l."actorId"=me."userId" AND l."targetId"=p."userId" AND l.decision<>'rewound')
 AND NOT EXISTS(SELECT FROM "Block" b WHERE (b."actorId",b."targetId") IN ((me."userId",p."userId"),(p."userId",me."userId")))
 AND NOT EXISTS(SELECT FROM "Report" r WHERE (r."reporterId",r."subjectId") IN ((me."userId",p."userId"),(p."userId",me."userId")))
 AND NOT EXISTS(SELECT FROM "Match" m WHERE m."memberA"=least(me."userId",p."userId") AND m."memberB"=greatest(me."userId",p."userId"))
 AND NOT EXISTS(SELECT FROM "Interaction" x WHERE x.kind='request' AND x."actorId"=me."userId" AND x."targetId"=p."userId")
)
SELECT * FROM ranked
${after ? Prisma.sql`WHERE (-rank,km,id)>(${-after.rank},${after.km},${after.id}::uuid)` : Prisma.empty}
ORDER BY rank DESC, km, id LIMIT 50`;
}
export async function cards(id: string, ids: string[]) {
  const allowed = await eligible(id, ids);
  const badges = await members().verification.findMany({
    where: {
      userId: { in: allowed.map((p) => p.userId) },
      ...valid(),
      badge: { not: null },
    },
    select: { userId: true, badge: true },
  });
  return allowed.map((p) => ({
    ...details(p),
    id: p.userId,
    badges: [
      ...new Set(
        badges.filter((b) => b.userId === p.userId).map((b) => b.badge!),
      ),
    ],
  }));
}
export async function feed(id: string, input: unknown) {
  const f = filters.parse(input ?? {}),
    m = members();
  const sign = (s: string) =>
    createHmac("sha256", process.env.CHAT_KEY!)
      .update(JSON.stringify([id, { ...f, cursor: undefined }, s]))
      .digest("base64url");
  let after: Candidate | undefined;
  if (f.cursor) {
    const [raw, sig] = f.cursor.split(".");
    if (sign(raw) !== sig) throw Error();
    after = JSON.parse(Buffer.from(raw, "base64url").toString());
  }
  const out = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const rows: Candidate[] = await m.$queryRaw(candidateQuery(id, f, after));
    const allowed = await cards(
      id,
      rows.map((x) => x.id),
    );
    for (const row of rows) {
      after = row;
      const p = allowed.find((v) => v.id === row.id);
      if (p) out.push({ ...p, age: row.years, km: row.km });
      if (out.length === f.size) break;
    }
    if (after && (rows.length === 50 || out.length === f.size)) {
      const raw = Buffer.from(
        JSON.stringify({ km: after.km, rank: after.rank, id: after.id }),
      ).toString("base64url");
      cursor = raw + "." + sign(raw);
    } else cursor = null;
    if (!cursor || out.length === f.size) break;
  }
  return { cards: out, cursor };
}
