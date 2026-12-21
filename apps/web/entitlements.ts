import { members } from "./member";
export function flags(plans: string[]) {
  const premium = plans.includes("premium"),
    plus = premium || plans.includes("plus");
  return {
    tier: premium ? "premium" : plus ? "plus" : "free",
    unlimited: plus,
    rewind: plus,
    incoming: plus,
    advanced: premium,
    boost: premium,
    requests: premium,
    receipts: premium,
  };
}
export async function rights(userId: string) {
  const m = members(),
    now = new Date();
  const old = await m.subscription.findMany({
    where: { userId, state: "active", validUntil: { gt: now } },
  });
  const grants = await m.purchase.findMany({
    where: {
      userId,
      until: { gt: now },
      state: { in: ["active", "ending", "past_due"] },
    },
  });
  return flags([...old.map((x) => x.plan), ...grants.map((x) => x.item)]);
}
export async function spend(userId: string) {
  if (!(await rights(userId)).boost) throw Error();
  return members().$transaction(async (t) => {
    await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"boost:" + userId}))`;
    const now = new Date();
    if (await t.boost.findFirst({ where: { userId, end: { gt: now } } }))
      return { error: "A boost is already running." };
    const credit = await t.boost.findFirst({
      where: { userId, credits: { gt: 0 }, start: null, end: null },
    });
    if (!credit) return { error: "No boost credits left." };
    const end = new Date(+now + 1800000);
    await t.boost.update({
      where: { id: credit.id },
      data: { credits: 0, start: now, end },
    });
    return { end };
  });
}
