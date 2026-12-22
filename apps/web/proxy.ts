import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
export async function proxy(request: NextRequest) {
  const h = new Headers(request.headers);
  const nonce = btoa(crypto.randomUUID());
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'nonce-" +
      nonce +
      "' 'strict-dynamic' " +
      (process.env.NODE_ENV === "development" ? "'unsafe-eval' " : "") +
      "https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com",
    "connect-src 'self' https://us.i.posthog.com https://challenges.cloudflare.com " +
      (process.env.LIVEKIT_URL?.split("/").slice(0, 3).join("/") || "") +
      (process.env.LOCAL_SIMULATION === "1"
        ? " ws://127.0.0.1:7880 http://127.0.0.1:7880"
        : ""),
  ].join("; ");
  h.set("Content-Security-Policy", policy);
  h.set("x-nonce", nonce);
  const forward = () => {
    const res = NextResponse.next({ request: { headers: h } });
    res.headers.set("Content-Security-Policy", policy);
    res.headers.set("Cache-Control", "private,no-store");
    return res;
  };
  let response = forward();
  if (!process.env.SUPABASE_URL || request.nextUrl.pathname !== "/")
    return response;
  const client = createServerClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          for (const { name, value } of items) request.cookies.set(name, value);
          h.set("cookie", request.headers.get("cookie") || "");
          response = forward();
          for (const { name, value, options } of items)
            response.cookies.set(name, value, {
              ...options,
              httpOnly: true,
              sameSite: "lax",
              secure: request.nextUrl.protocol === "https:",
            });
        },
      },
    },
  );
  await client.auth.getUser();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = { matcher: ["/((?!api/|_next/|favicon.ico).*)"] };
