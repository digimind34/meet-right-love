import { current } from "../../../member";
import { client, identity } from "../../../lib";
import { createClient } from "@supabase/supabase-js";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const auth = await client(true),
    { step, user } = await identity(auth);
  if (!user || step !== "dashboard") return new Response(null, { status: 204 });
  if ((await current()).status !== "active")
    return new Response(null, { status: 204 });
  const jwt = (await auth.auth.getSession()).data.session?.access_token;
  if (!jwt) return new Response(null, { status: 204 });
  const supa = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      accessToken: async () => jwt,
    },
  );
  await supa.realtime.setAuth(jwt);
  const channel = supa.channel("member:" + user.id, {
    config: { private: true },
  });
  let done = false;
  const body = new ReadableStream({
    start(controller) {
      const send = (s: string) => {
        if (!done)
          controller.enqueue(new TextEncoder().encode("data: " + s + "\n\n"));
      };
      const timer = setTimeout(close, 48000);
      function close() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        void supa.removeChannel(channel);
        try {
          controller.close();
        } catch {}
      }
      req.signal.addEventListener("abort", close, { once: true });
      channel
        .on("broadcast", { event: "refresh" }, () => send("refresh"))
        .subscribe((state) => {
          if (state === "SUBSCRIBED") send("ready");
          if (state === "CHANNEL_ERROR" || state === "TIMED_OUT") close();
        });
    },
    cancel() {
      done = true;
      void supa.removeChannel(channel);
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private,no-store,no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
