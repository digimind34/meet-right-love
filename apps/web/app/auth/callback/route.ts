import { client, limit, origin } from "../../../lib";
import { NextResponse } from "next/server";
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams,
    code = p.get("code");
  if (code && (await limit("callback"))) {
    const { error } = await (await client()).auth.exchangeCodeForSession(code);
    if (!error)
      return NextResponse.redirect(
        new URL(p.get("reset") === "1" ? "/?mode=reset" : "/", origin()),
      );
  }
  return NextResponse.redirect(new URL("/?notice=failed", origin()));
}
