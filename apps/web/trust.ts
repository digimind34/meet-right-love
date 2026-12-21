import { db } from "@mrl/db";
import { members } from "./member";
import { endRoom } from "./comms";
import { score, type Metrics } from "./risk";
import { randomUUID, createHmac } from "node:crypto";
import { cookies } from "next/headers";
export const since = () => new Date(Date.now() - 30 * 86400000);
export async function record(
  subject: string,
  kind: string,
  detail: string,
  actor?: string,
) {
  await members().safetyEvent.create({
    data: { subject, actor, kind, detail },
  });
}
export async function device(id: string) {
  const jar = await cookies();
  let token = jar.get("mrl_device")?.value;
  if (!token || !/^[-0-9a-f]{36}$/.test(token)) {
    token = randomUUID();
    jar.set("mrl_device", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: !!process.env.VERCEL,
      maxAge: 2592000,
      path: "/",
    });
  }
  const detail = createHmac("sha256", process.env.RATE_SECRET!)
    .update("device:" + token)
    .digest("hex");
  if (
    !(await members().safetyEvent.findFirst({
      where: {
        subject: id,
        kind: "device",
        detail,
        createdAt: { gte: since() },
      },
    }))
  )
    await record(id, "device", detail);
}
export async function risk(subject: string) {
  const m = members();
  const users = await db.user.findMany({
    where: { OR: [{ id: subject }, { status: "active" }] },
    select: { id: true, createdAt: true },
  });
  const rows = await m.$queryRaw<Array<Omit<Metrics, "age"> & { id: string }>>`
WITH pairs AS (SELECT m.id,v.id uid,v.other,c.id cid,
(SELECT "senderId" FROM "Message" WHERE "conversationId"=c.id ORDER BY "createdAt",id LIMIT 1) starter,
(SELECT count(distinct "senderId")=2 FROM "Message" WHERE "conversationId"=c.id) exchanged
FROM "Match" m CROSS JOIN LATERAL (VALUES(m."memberA",m."memberB"),(m."memberB",m."memberA")) v(id,other)
LEFT JOIN "Conversation" c ON c."matchId"=m.id WHERE m."createdAt">=now()-interval '30 days'),
stats AS (SELECT uid,count(*)::int matches,count(cid)::int conversations,count(*) FILTER(WHERE starter=uid)::int first,
count(*) FILTER(WHERE starter=uid AND exchanged)::int replies,count(*) FILTER(WHERE exchanged)::int AS "twoWay",
count(*) FILTER(WHERE cid IS NOT NULL AND EXISTS(SELECT FROM "Report" r WHERE r."subjectId"=uid AND r."reporterId"=other AND r.state<>'dismissed' AND r."createdAt">=now()-interval '30 days'))::int reports FROM pairs GROUP BY uid),
photos AS (SELECT "ownerId" uid,count(*)::int photos,count(*) FILTER(WHERE state='approved')::int passed FROM "Media" WHERE "createdAt">=now()-interval '30 days' AND state<>'pending' GROUP BY 1),
signals AS (SELECT subject uid,count(*) FILTER(WHERE kind='scam')::int scams,count(*) FILTER(WHERE kind='ring')::int rings,
count(*) FILTER(WHERE kind='device' AND EXISTS(SELECT FROM "SafetyEvent" d WHERE d.kind='device' AND d.subject<>s.subject AND d.detail=s.detail AND d."createdAt">=now()-interval '30 days'))::int devices
FROM "SafetyEvent" s WHERE "createdAt">=now()-interval '30 days' GROUP BY 1)
SELECT uid id,coalesce(reports,0) reports,coalesce(conversations,0) conversations,coalesce(first,0) first,coalesce(replies,0) replies,coalesce(matches,0) matches,coalesce("twoWay",0) "twoWay",coalesce(photos,0) photos,coalesce(passed,0) passed,coalesce(scams,0) scams,coalesce(rings,0) rings,coalesce(devices,0) devices FROM stats FULL JOIN photos USING(uid) FULL JOIN signals USING(uid)`;
  const zero: Metrics = {
    age: 0,
    reports: 0,
    conversations: 0,
    first: 0,
    replies: 0,
    matches: 0,
    twoWay: 0,
    photos: 0,
    passed: 0,
    devices: 0,
    scams: 0,
    rings: 0,
  };
  const totals = { ...zero },
    pool = new Set(users.map((u) => u.id));
  for (const r of rows)
    if (pool.has(r.id))
      for (const k of Object.keys(zero) as (keyof Metrics)[])
        if (k !== "age") totals[k] += r[k] || 0;
  const user = users.find((x) => x.id === subject);
  if (!user) throw Error();
  return score(
    {
      ...zero,
      ...rows.find((x) => x.id === subject),
      age: Math.floor((Date.now() - user.createdAt.getTime()) / 86400000),
    },
    totals,
  );
}
export async function revoke(id: string) {
  const m = members(),
    matches = await m.match.findMany({
      where: { OR: [{ memberA: id }, { memberB: id }] },
      select: { id: true },
    });
  const ids = matches.map((x) => x.id);
  const live = await m.call.findMany({
    where: { conversationIdRef: { matchId: { in: ids } }, endedAt: null },
  });
  await m.shareDateRecord.updateMany({
    where: { matchId: { in: ids } },
    data: { revokedAt: new Date() },
  });
  await m.device.updateMany({
    where: { userId: id },
    data: { revokedAt: new Date() },
  });
  await m.call.updateMany({
    where: { id: { in: live.map((c) => c.id) } },
    data: { endedAt: new Date(), state: "ended" },
  });
  for (const c of live) if (c.state === "active") await endRoom(c.room);
}
export async function restrict(
  id: string,
  status: "banned" | "active" | "shadow",
  reason: string,
  actor?: string,
) {
  const result = await db.user.updateMany({
    where: {
      id,
      status: { in: actor ? ["active", "shadow", "banned"] : ["active"] },
    },
    data: { status, consentVersion: randomUUID() },
  });
  if (!result.count) return;
  await record(id, "audit", status + " · " + reason, actor);
  if (status !== "active") await revoke(id);
}
export async function assess(id: string) {
  const m = members();
  const reports = await m.report.findMany({
    where: { subjectId: id, state: "open", createdAt: { gte: since() } },
    distinct: ["reporterId"],
  });
  const people = reports.map((r) => r.reporterId);
  if (people.length >= 3) {
    const prior = await m.match.count({
      where: {
        OR: [
          { memberA: id, memberB: { in: people } },
          { memberB: id, memberA: { in: people } },
        ],
      },
    });
    if (prior >= 3)
      await restrict(
        id,
        "banned",
        "Three independent matched reports in 30 days",
      );
  }
}
export async function vouchCycle(
  giver: string,
  recipient: string,
  m: import("./comms").Tx = members(),
) {
  const cycle = await m.$queryRaw<
    { found: boolean }[]
  >`WITH RECURSIVE reach(id) AS (SELECT ${recipient}::uuid UNION SELECT v."recipientId" FROM "Vouch" v JOIN reach ON v."giverId"=reach.id WHERE v.active) SELECT EXISTS(SELECT FROM reach WHERE id=${giver}::uuid) found`;
  if (cycle[0].found) {
    await m.safetyEvent.create({
      data: {
        subject: giver,
        actor: recipient,
        kind: "ring",
        detail: "Vouch cycle",
      },
    });
    return true;
  }
  return false;
}
