import { stripeWebhook } from "../../../webhook";
export async function POST(req: Request) {
  return stripeWebhook(req);
}
