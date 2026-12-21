import { members } from "../../../member";
import { settings, usable, decrypt, rooms } from "../../../comms";
import { generic } from "../../../social";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (
    !process.env.CRON_SECRET ||
    req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 403 });
  const m = members(),
    now = new Date();
  const due = {
    deliveredAt: null,
    OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
  };
  for (const item of await m.outbox.findMany({
    where: {
      ...due,
      OR: undefined,
      AND: [
        { OR: due.OR },
        {
          OR: [
            { dedup: { startsWith: "end:" } },
            { dedup: { startsWith: "message:" } },
            { dedup: { startsWith: "match:" } },
            { payload: { path: ["kind"], equals: "notice" } },
          ],
        },
      ],
    },
    take: 40,
  })) {
    const payload = item.payload as { kind: string; room: string; id: string };
    if (!["notice", "end-room"].includes(payload.kind)) continue;
    if (
      !(
        await m.outbox.updateMany({
          where: { id: item.id, ...due },
          data: {
            leaseUntil: new Date(+now + 120000),
            attempts: { increment: 1 },
          },
        })
      ).count
    )
      continue;
    try {
      if (payload.kind === "end-room") await rooms().deleteRoom(payload.room);
      else {
        const n = await m.notification.findUniqueOrThrow({
          where: { id: payload.id },
        });
        const prefs = await settings(n.userId);
        if (
          n.state === "unread" &&
          prefs[n.type as "match" | "message" | "call" | "request"] &&
          (await usable(n.userId, n.resource))
        ) {
          const devices = await m.device.findMany({
            where: { userId: n.userId, revokedAt: null },
          });
          for (const d of devices) {
            const token = decrypt<string>(d.userId, d.token);
            if (
              d.platform === "expo" &&
              prefs.push &&
              process.env.EXPO_ACCESS_TOKEN
            ) {
              if (!(await usable(n.userId, n.resource))) break;
              const result = await fetch(
                "https://exp.host/--/api/v2/push/send",
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + process.env.EXPO_ACCESS_TOKEN,
                  },
                  body: JSON.stringify({ to: token, body: generic }),
                },
              );
              if (!result.ok || (await result.json()).data.status !== "ok")
                throw Error();
            }
            if (
              d.platform === "email" &&
              prefs.digest &&
              process.env.RESEND_API_KEY &&
              process.env.MAIL_FROM
            ) {
              const day = now.toISOString().slice(0, 10);
              const result = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: "Bearer " + process.env.RESEND_API_KEY,
                  "Idempotency-Key": "digest-" + n.userId + day,
                },
                body: JSON.stringify({
                  to: token,
                  from: process.env.MAIL_FROM,
                  subject: "Your daily update",
                  text: "You have unread activity on Meet Right Love. Open your inbox to catch up.",
                }),
              });
              if (!result.ok) throw Error();
            }
          }
        }
      }
      await m.outbox.update({
        where: { id: item.id },
        data: { deliveredAt: new Date() },
      });
    } catch {
      continue;
    }
  }
  return Response.json({ ok: true });
}
