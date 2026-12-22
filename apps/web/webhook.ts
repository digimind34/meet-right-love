import { provider, reconcile } from "./billing";
import type Stripe from "stripe";
export async function stripeWebhook(req: Request, api?: Stripe) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response(null, { status: 503 });
  if (Number(req.headers.get("content-length")) > 1048576)
    return new Response(null, { status: 413 });
  let event: Stripe.Event;
  try {
    api ??= provider();
    event = api.webhooks.constructEvent(
      await req.text(),
      req.headers.get("stripe-signature") || "",
      secret,
    );
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await reconcile(event, api);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
