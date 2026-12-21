import { sandbox, fixture } from "../sandbox";
import { db } from "@mrl/db";
import { client, identity } from "../lib";
import Panel from "./panel";
export const dynamic = "force-dynamic";
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; notice?: string }>;
}) {
  const { mode, notice } = await searchParams;
  if (!process.env.SUPABASE_URL)
    return (
      <main>
        <h1>Meet Right Love</h1>
        <p>Account services are unavailable.</p>
      </main>
    );
  const demo = await fixture();
  const { user, step } = await identity(await client(true));
  let active = false;
  if (user && step === "dashboard")
    active =
      (
        await db.user.upsert({
          where: { authId: user.id },
          create: {
            authId: user.id,
            lastActive: new Date(),
            emailProof: user.email_confirmed_at,
            phoneProof: user.phone_confirmed_at,
          },
          update: {
            lastActive: new Date(),
            emailProof: user.email_confirmed_at,
            phoneProof: user.phone_confirmed_at,
          },
        })
      ).status === "active";
  return (
    <main>
      <header>
        <b>♡</b> Meet Right Love{" "}
        <a className="text-sm ml-3" href="/community">
          Community
        </a>{" "}
        <a className="text-sm ml-3" href="/account">
          Membership & privacy
        </a>
      </header>
      {sandbox() && (
        <section className="card mt-6">
          <h3>Preview walkthrough</h3>
          <p>
            Use fictional details only. Test profiles are visible to other
            preview testers. Identity checks are simulated.
          </p>
          {demo && (
            <p>
              <a href="/onboarding">Continue profile</a> ·{" "}
              <a href="/discover">Discover</a>
            </p>
          )}
          <form action="/api/walkthrough" method="post">
            <button name="mode" value={demo ? "exit" : "start"}>
              {demo ? "Leave walkthrough" : "Try onboarding"}
            </button>
          </form>
        </section>
      )}
      <div className="gridder">
        <aside>
          <small>GREATER TORONTO AREA</small>
          <h1>
            Shared faith.
            <br />
            <em>Real connection.</em>
          </h1>
          <p>
            Find someone who shares your values across Toronto's Nigerian
            Christian community.
          </p>
          <div className="ornament" aria-hidden="true">
            ♡<span>♡</span>
          </div>
        </aside>
        <Panel
          step={step}
          active={active}
          mode={mode}
          notice={notice}
          enrolled={!!user?.factors?.some((f) => f.status === "verified")}
        />
      </div>
    </main>
  );
}
