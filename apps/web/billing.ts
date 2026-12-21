import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { members, eligible } from "./member";
import { origin } from "./lib";
import { z } from "zod";
import { sandbox } from "./sandbox";
import { db } from "@mrl/db";
export const items = z.enum(["plus", "premium", "boost", "gift"]);
type Item = z.infer<typeof items>;
export function provider() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key?.startsWith("sk_test_")) throw Error();
  return new Stripe(key, { timeout: 8000 });
}
const price = (item: Item) => process.env["STRIPE_PRICE_" + item.toUpperCase()];
export async function grant(
  event: string,
  ref: string,
  userId: string,
  item: Item,
  until: Date,
  state: string,
  customer: string | null,
) {
  const m = members();
  return m.$transaction(async (t) => {
    await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ref}))`;
    if (await t.paymentEvent.findUnique({ where: { providerRef: event } }))
      return;
    await t.paymentEvent.create({ data: { providerRef: event } });
    const old = await t.purchase.findUnique({ where: { ref } });
    if (old && old.userId !== userId) throw Error();
    if (old && ["boost", "gift"].includes(item)) return;
    if (
      item === "boost" ||
      (item === "premium" &&
        state === "active" &&
        (!old || old.until < until || old.item !== "premium"))
    )
      await t.boost.create({ data: { userId, credits: 1 } });
    const data = {
      userId,
      customer,
      item: item === "gift" ? "plus" : item,
      until,
      state,
    };
    await t.purchase.upsert({
      where: { ref },
      create: { ref, ...data },
      update: data,
    });
  });
}
export async function billing(id: string, input: unknown) {
  const { action, item, target } = z
    .object({
      action: z.enum(["checkout", "portal", "simulate", "cancel"]),
      item: items.optional(),
      target: z.uuid().optional(),
    })
    .parse(input);
  const m = members(),
    return_url = origin() + "/account";
  const last = await m.purchase.findFirst({
    where: { userId: id, customer: { not: null } },
    orderBy: { createdAt: "desc" },
  });
  if (action === "portal") {
    if (!last?.customer) throw Error();
    return {
      url: (
        await provider().billingPortal.sessions.create({
          customer: last.customer,
          return_url,
        })
      ).url,
    };
  }
  let owner = id;
  if (item === "gift") {
    if (
      !target ||
      !(await eligible(id, target)).length ||
      !(await m.match.findFirst({
        where: {
          state: "active",
          OR: [
            { memberA: id, memberB: target },
            { memberA: target, memberB: id },
          ],
        },
      }))
    )
      throw Error();
    owner = target;
  }
  if (action === "simulate" || action === "cancel") {
    const u = await db.user.findUniqueOrThrow({ where: { id } });
    if (
      !(sandbox() && u.authId.startsWith("walkthrough:")) &&
      !(
        process.env.LOCAL_SIMULATION === "1" &&
        !process.env.VERCEL &&
        process.env.SUPABASE_URL === "http://127.0.0.1:54321"
      )
    )
      throw Error();
    if (action === "cancel") {
      await m.purchase.updateMany({
        where: {
          userId: id,
          ref: { startsWith: "demo-sub:" },
          state: "active",
        },
        data: { state: "ending" },
      });
      return { ok: true };
    }
    if (!item) throw Error();
    if (
      item === "boost" &&
      !(await (await import("./entitlements")).rights(id)).boost
    )
      throw Error();
    if (
      sandbox() &&
      owner !== id &&
      !(
        await db.user.findUniqueOrThrow({ where: { id: owner } })
      ).authId.startsWith("walkthrough:")
    )
      throw Error();
    const ref = ["plus", "premium"].includes(item)
      ? "demo-sub:" + id
      : "demo:" + randomUUID();
    const existing = await m.purchase.findUnique({ where: { ref } });
    await grant(
      randomUUID(),
      ref,
      owner,
      item,
      existing && existing.until > new Date()
        ? existing.until
        : new Date(Date.now() + (item === "boost" ? 1800000 : 2592000000)),
      "active",
      null,
    );
    return { ok: true };
  }
  if (
    item === "boost" &&
    !(await (await import("./entitlements")).rights(id)).boost
  )
    throw Error();
  if (!item || !price(item)) throw Error();
  const recurring = item === "plus" || item === "premium";
  const metadata = { app: "mrl", owner, item };
  const session = await provider().checkout.sessions.create({
    mode: recurring ? "subscription" : "payment",
    line_items: [{ price: price(item), quantity: 1 }],
    customer: last?.customer || undefined,
    customer_update: last ? { address: "auto" } : undefined,
    metadata,
    subscription_data: recurring ? { metadata } : undefined,
    automatic_tax: { enabled: true },
    billing_address_collection: "required",
    success_url: return_url,
    cancel_url: return_url,
  });
  return { url: session.url };
}
export async function reconcile(event: Stripe.Event, stripe = provider()) {
  if (event.livemode) throw Error();
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const s = await stripe.checkout.sessions.retrieve(event.data.object.id, {
      expand: ["line_items"],
    });
    if (
      s.mode !== "payment" ||
      s.payment_status !== "paid" ||
      s.metadata?.app !== "mrl"
    )
      return;
    const item = z.enum(["gift", "boost"]).parse(s.metadata.item);
    if (!price(item) || s.line_items?.data[0].price?.id !== price(item))
      throw Error();
    return grant(
      event.id,
      s.id,
      z.uuid().parse(s.metadata.owner),
      item,
      new Date(s.created * 1000 + (item === "gift" ? 2592000000 : 1800000)),
      "active",
      null,
    );
  }
  let sub: string | undefined;
  if (
    event.type === "invoice.paid" ||
    event.type === "invoice.payment_failed"
  ) {
    const v = event.data.object.parent?.subscription_details?.subscription;
    sub = typeof v === "string" ? v : v?.id;
  } else if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  )
    sub = event.data.object.id;
  if (!sub) return;
  const s = await stripe.subscriptions.retrieve(sub);
  if (s.metadata.app !== "mrl") return;
  const line = s.items.data[0];
  const item = (["plus", "premium"] as const).find(
    (k) => price(k) === line.price.id,
  );
  if (!item) throw Error();
  const owner = z.uuid().parse(s.metadata.owner);
  const prev = await members().purchase.findUnique({ where: { ref: sub } });
  const until =
    s.status === "active"
      ? new Date(line.current_period_end * 1000)
      : (prev?.until ?? new Date(0));
  const state =
    s.status === "active"
      ? s.cancel_at_period_end
        ? "ending"
        : "active"
      : s.status === "past_due"
        ? "past_due"
        : "expired";
  await grant(
    event.id,
    sub,
    owner,
    item,
    until,
    state,
    typeof s.customer === "string" ? s.customer : s.customer.id,
  );
}
