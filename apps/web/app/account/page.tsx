"use client";
import { useEffect, useState } from "react";
import "../member.css";
type Person = { id: string; name: string };
type Account = {
  id: string;
  status: string;
  rights: { tier: string; incoming: boolean; boost: boolean };
  demo: boolean;
  credits: number;
  state: { item: string; state: string; until: string }[];
};
export default function AccountPage() {
  const [a, set] = useState<Account>(),
    [note, say] = useState(""),
    [likes, list] = useState<Person[]>([]),
    [matches, people] = useState<Person[]>([]),
    [busy, lock] = useState(false);
  async function load() {
    const r = await fetch("/api/account", { cache: "no-store" });
    if (!r.ok) {
      set(undefined);
      people([]);
      list([]);
      say("Sign in to manage your account.");
      return;
    }
    const x: Account = await r.json();
    set(x);
    if (x.status !== "active") {
      list([]);
      people([]);
      return;
    }
    if (!x.rights.incoming) list([]);
    for (const op of x.rights.incoming ? ["incoming", "inbox"] : ["inbox"]) {
      const v = await fetch("/api/member", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op }),
      });
      if (!v.ok) {
        list([]);
        people([]);
        say("Connections are unavailable. Try again later.");
        return;
      }
      const { cards } = await v.json();
      if (op === "incoming") list(cards ?? []);
      else people((cards ?? []).filter((p: { matched: boolean }) => p.matched));
    }
  }
  useEffect(() => {
    void load();
    const refresh = () => {
      if (!document.hidden)
        void load().catch(() => {
          people([]);
          list([]);
        });
    };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  async function send(op: string, extra: object = {}, method = "POST") {
    lock(true);
    say("");
    try {
      const r = await fetch(op === "like" ? "/api/member" : "/api/account", {
        method,
        headers: {
          "Content-Type": "application/json",
          "x-confirm": method === "DELETE" ? "DELETE" : "",
        },
        body: JSON.stringify({ op, ...extra }),
      });
      if (!r.ok) {
        say(
          method === "DELETE"
            ? "Erasure is not confirmed. Follow up with support."
            : "Action unavailable. Check membership and try again.",
        );
        return;
      }
      if (method === "PUT") {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(await r.blob());
        link.download = "my-information.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        return;
      }
      if (method === "DELETE") {
        location.replace("/");
        return;
      }
      const result = await r.json();
      if (result.url) {
        location.assign(result.url);
        return;
      }
      list([]);
      people([]);
      say(
        result.error ||
          (result.matched ? "You matched. Open Inbox." : "Saved."),
      );
      await load();
    } catch {
      say("Couldn’t confirm the change. Please refresh.");
    } finally {
      lock(false);
    }
  }
  function buy(item: string, target?: string) {
    return send("billing", {
      item,
      target,
      action: a?.demo ? "simulate" : "checkout",
    });
  }
  return (
    <main className="member guide">
      <header>
        <a href="/">♡ Meet Right Love</a>
        <a href="/discover">Discover</a>
      </header>
      <section>
        <h1>Your account</h1>
        <p role="status">{note}</p>
        {a && (
          <fieldset disabled={busy}>
            <p className="hint">Member ID · {a.id}</p>
            {a.status === "active" && (
              <>
                <h2>Membership · {a.rights.tier}</h2>
                <p>
                  Preview only. No real charges. Free includes discovery, basic
                  filters, 25 likes per day and chat with matches.
                </p>
                <article>
                  <h2>Plus</h2>
                  <p>
                    Unlimited daily likes, rewind and eligible incoming likes.
                    Speed limits still apply.
                  </p>
                  <button onClick={() => buy("plus")}>
                    {a.demo ? "Simulate" : "Test"} Plus
                  </button>
                </article>
                <article>
                  <h2>Premium</h2>
                  <p>
                    All Plus benefits, message requests, opt-in read receipts,
                    multiple denominations, custom distance and boost credits.
                  </p>
                  <button onClick={() => buy("premium")}>
                    {a.demo ? "Simulate" : "Test"} Premium
                  </button>
                </article>
                {a.state.map((x, i) => (
                  <p key={i}>
                    {x.item} · {x.state} ·{" "}
                    {new Date(x.until).toLocaleDateString()}
                  </p>
                ))}
                <button
                  onClick={() =>
                    send("billing", { action: a.demo ? "cancel" : "portal" })
                  }
                >
                  {a.demo ? "Cancel at period end" : "Manage test subscription"}
                </button>
                {a.rights.boost && (
                  <>
                    <h2>Boosts · {a.credits} available</h2>
                    <button onClick={() => buy("boost")}>
                      Add test credit
                    </button>
                    <button disabled={!a.credits} onClick={() => send("boost")}>
                      Boost for 30 minutes
                    </button>
                  </>
                )}
                {a.rights.incoming && (
                  <>
                    <h2>Incoming likes</h2>
                    {likes.length === 0 && <p>No new introductions.</p>}
                    {likes.map((x) => (
                      <button
                        key={x.id}
                        onClick={() => send("like", { data: { target: x.id } })}
                      >
                        Like {x.name} back
                      </button>
                    ))}
                  </>
                )}
                {matches.length > 0 && (
                  <>
                    <h2>Gift 30 days of Plus</h2>
                    {matches.map((x) => (
                      <button key={x.id} onClick={() => buy("gift", x.id)}>
                        Gift to {x.name}
                      </button>
                    ))}
                  </>
                )}
              </>
            )}
            <h2>Privacy</h2>
            <a href="/privacy">Read the privacy policy</a>
            <button onClick={() => send("export", {}, "PUT")}>
              Download my information
            </button>
            <button
              onClick={() => {
                if (
                  confirm(
                    "Erase your private congregation? Hiding can no longer identify it.",
                  )
                )
                  void send("forget");
              }}
            >
              Erase congregation
            </button>
            <h2>Request human review</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send("appeal", {
                  reason: new FormData(e.currentTarget).get("reason"),
                });
              }}
            >
              <select name="reason" aria-label="Appeal reason">
                {[
                  "Mistaken restriction",
                  "Compromised account",
                  "Badge review",
                  "Other",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button>Submit appeal</button>
            </form>
            <details>
              <summary>Delete account</summary>
              <p>
                This permanently removes your profile, photos, matches and
                conversations.
              </p>
              <button
                onClick={() => {
                  if (
                    prompt("Type DELETE to confirm permanent deletion") ===
                    "DELETE"
                  )
                    void send("delete", {}, "DELETE");
                }}
              >
                Delete permanently
              </button>
            </details>
          </fieldset>
        )}
      </section>
    </main>
  );
}
