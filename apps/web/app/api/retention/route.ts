import { retention } from "../../../retention";
export async function GET(req: Request) {
  if (
    !process.env.CRON_SECRET ||
    req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 403 });
  const r = await retention();
  return Response.json(r, { status: r.failed ? 503 : 200 });
}
