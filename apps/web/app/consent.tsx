"use client";
import { useState, useEffect } from "react";
export default function Consent() {
  const [open, show] = useState(false);
  useEffect(() => {
    show(!document.cookie.includes("mrl_analytics="));
  }, []);
  async function choose(analytics: boolean) {
    const r = await fetch("/api/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analytics }),
    }).catch(() => null);
    if (analytics && !r?.ok) return;
    document.cookie =
      "mrl_analytics=" +
      (analytics ? "yes" : "no") +
      "; SameSite=Lax; Path=/; Max-Age=15552000" +
      (location.protocol === "https:" ? "; Secure" : "");
    show(false);
  }
  return (
    <aside className="cookie">
      <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> ·{" "}
      <button onClick={() => show(!open)}>Cookie settings</button>
      {open && (
        <div>
          <p>
            We use essential cookies for sign-in and fraud prevention. May we
            count visits to signup, dashboard and sign-out screens using a
            random session ID?
          </p>
          <button onClick={() => choose(false)}>Essential only</button>{" "}
          <button onClick={() => choose(true)}>Allow analytics</button>
        </div>
      )}
    </aside>
  );
}
