import { reveal } from "../../../comms";
import { origin } from "../../../lib";
export async function POST(req: Request) {
  if (req.headers.get("origin") !== origin())
    return new Response(null, { status: 403 });
  try {
    const result = await reveal((await req.json()).token);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json(
      {},
      {
        status: 503,
        headers: { "Retry-After": "5", "Cache-Control": "no-store" },
      },
    );
  }
}
