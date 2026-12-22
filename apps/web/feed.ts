import { photoLinks } from "./media-links";
import { rights } from "./entitlements";
import { Prisma } from "@prisma/client";
import { encrypt, decrypt } from "./comms";
import { z } from "zod";
import { members, details, eligible } from "./member";
import { valid } from "./verification";
import { denominations, intents, genders } from "@mrl/shared/profile";

export const filters = z.object({
  min: z.number().int().min(18).max(119).default(18),
  max: z.number().int().min(18).max(119).default(119),
  distance: z.number().min(1).max(300).default(300),
  gender: z.enum(genders).optional(),
  denominations: z.array(z.enum(denominations)).min(1).max(6).optional(),
  denomination: z.enum(denominations).optional(),
  intent: z.enum(intents).optional(),
  cursor: z.string().max(350).optional(),
  size: z.number().int().min(1).max(20).default(10),
});
type Candidate = {
  id: string;
  years: number;
  km: number;
  score: number;
  rank: number;
};
export function candidateQuery(
  id: string,
  f: z.infer<typeof filters>,
  after?: Candidate,
) {
  return Prisma.sql`
WITH viewer AS MATERIALIZED (select "userId",location,"denominationId", ARRAY(SELECT "intentId" FROM "ProfileIntent" WHERE "profileId"=v.id) goals from "Profile" v where "userId"=${id}::uuid), candidates AS MATERIALIZED (
 -- Bound expensive intent/boost/verification scoring to a deterministic nearby pool.
 SELECT p.id AS profile_id, p."userId" AS id, p."denominationId", a.years,
 round(ST_Distance(p.location,me.location)/1000)::int km,
 ST_Distance(p.location,me.location) AS distance_m
 FROM viewer me JOIN "Profile" p ON p."userId"<>me."userId"
 JOIN LATERAL (SELECT years FROM member_age WHERE id=p."userId" OFFSET 0) a ON TRUE
 JOIN "Denomination" d ON d.id=p."denominationId"
 WHERE p."publishedAt" IS NOT NULL AND a.years BETWEEN ${f.min} AND ${f.max}
 AND ST_DWithin(p.location,me.location,${f.distance * 1000})
 ${f.gender ? Prisma.sql`AND p.gender=${f.gender}` : Prisma.empty}
 ${f.denominations ? Prisma.sql`AND d.slug IN (${Prisma.join(f.denominations)})` : Prisma.empty}
 ${f.denomination ? Prisma.sql`AND d.slug=${f.denomination}` : Prisma.empty}
 ${f.intent ? Prisma.sql`AND EXISTS(SELECT FROM "ProfileIntent" pi JOIN "Intent" i ON pi."intentId"=i.id WHERE pi."profileId"=p.id AND i.slug=${f.intent})` : Prisma.empty}
 AND NOT EXISTS(SELECT FROM "Like" l WHERE l."actorId"=me."userId" AND l."targetId"=p."userId" AND l.decision<>'rewound')
 AND NOT EXISTS(SELECT FROM "Block" b WHERE (b."actorId",b."targetId") IN ((me."userId",p."userId"),(p."userId",me."userId")))
 AND NOT EXISTS(SELECT FROM "Report" r WHERE (r."reporterId",r."subjectId") IN ((me."userId",p."userId"),(p."userId",me."userId")))
 AND NOT EXISTS(SELECT FROM "Match" m WHERE m."memberA"=least(me."userId",p."userId") AND m."memberB"=greatest(me."userId",p."userId"))
 AND NOT EXISTS(SELECT FROM "Interaction" x WHERE x.kind='request' AND x."actorId"=me."userId" AND x."targetId"=p."userId")
 ORDER BY ST_Distance(p.location,me.location), p."userId" LIMIT 1000
), goals AS (
 SELECT pi."profileId", count(*) AS total, count(*) FILTER(WHERE pi."intentId"=ANY(me.goals)) AS common
 FROM candidates c JOIN "ProfileIntent" pi ON pi."profileId"=c.profile_id CROSS JOIN viewer me GROUP BY pi."profileId"
), scored AS (
 SELECT c.id, c.years, c.km,
 (CASE WHEN c."denominationId"=me."denominationId" AND d.slug<>'Other' THEN 30 ELSE 0 END
 + coalesce(round(45.0*g.common/nullif(g.total+cardinality(me.goals)-g.common,0)),0)
 + greatest(0,25-round(c.distance_m/4000)))::int AS score,
 CASE WHEN boost."userId" IS NOT NULL THEN 8 ELSE 0 END +
 CASE WHEN EXISTS(SELECT FROM "Verification" v WHERE v."userId"=c.id AND v.status='approved' AND v.badge IS NOT NULL AND (v."expiresAt" IS NULL OR v."expiresAt">now())) THEN 3 ELSE 0 END AS bonus
 FROM candidates c CROSS JOIN viewer me
 JOIN "Denomination" d ON d.id=c."denominationId"
 LEFT JOIN goals g ON g."profileId"=c.profile_id LEFT JOIN public.active_boost boost ON boost."userId"=c.id
), ranked AS (SELECT *, score+bonus AS rank FROM scored)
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
    photoLinks: photoLinks(id, details(p).photos),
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
  if (
    (f.denominations || ![10, 25, 50, 100, 300].includes(f.distance)) &&
    !(await rights(id)).advanced
  )
    return {
      error:
        "Premium is required for custom distance or multiple denominations.",
    };
  const scope = JSON.stringify(["feed-v2", id, { ...f, cursor: undefined }]);
  let after: Candidate | undefined;
  if (f.cursor)
    after = decrypt<Candidate>(scope, Buffer.from(f.cursor, "base64url"));
  const out = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const rows: Candidate[] = await m.$queryRaw(candidateQuery(id, f, after));
    // The privacy service returns only IDs from this bounded batch. A map keeps
    // the join linear when a page contains many hidden or incomplete profiles.
    const allowed = await cards(
      id,
      rows.map((x) => x.id),
    );
    const allowedById = new Map(
      allowed.map((profile) => [profile.id, profile]),
    );
    for (const row of rows) {
      after = row;
      const p = allowedById.get(row.id);
      if (p) out.push({ ...p, age: row.years, km: row.km, score: row.score });
      if (out.length === f.size) break;
    }
    if (after && (rows.length === 50 || out.length === f.size)) {
      cursor = encrypt(scope, {
        km: after.km,
        rank: after.rank,
        id: after.id,
      }).toString("base64url");
    } else cursor = null;
    if (!cursor || out.length === f.size) break;
  }
  return { cards: out, cursor };
}
