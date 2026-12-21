"use client";
import { useState } from "react";
import "../member.css";
type Queue = {
  reports: { id: string; subjectId: string; evidence: string }[];
  signals: { id: string; subject: string; kind: string; detail: string }[];
  audit: {
    id: string;
    createdAt: string;
    actor: string;
    subject: string;
    detail: string;
  }[];
  media: { id: string; ownerId: string }[];
};
type Detail = {
  risk: Record<string, number>;
  status: string;
  badges: { id: string; badge: string }[];
};
export default function Admin() {
  const [q, queue] = useState<Queue>(),
    [info, show] = useState<Detail>(),
    [id, pick] = useState(""),
    [reason, choose] = useState(""),
    [msg, note] = useState("");
  async function run(op: string, target?: string, ref?: string) {
    note("");
    const r = await fetch("/api/admin", {
      method: "POST",
      body: JSON.stringify({ op, target, ref, reason: reason || undefined }),
    });
    if (!r.ok) {
      note(
        "Access denied or review unavailable. Check staff MFA and select a reason.",
      );
      show(undefined);
      queue(undefined);
      return;
    }
    const data = await r.json();
    if (op === "queue") queue(data);
    else if (op === "lookup") {
      pick(target!);
      show(data);
    } else {
      show(undefined);
      await run("queue");
      note("Decision recorded.");
    }
  }
  const lookup = (target: string) => (
    <button onClick={() => run("lookup", target)}>Review {target}</button>
  );
  const decide = (op: string, t: string, ref?: string) => (
    <button
      disabled={!reason}
      onClick={() => {
        if (confirm(op + " for " + t + "?")) void run(op, t, ref);
      }}
    >
      {op}
    </button>
  );
  return (
    <main className="member">
      <header>
        Trust &amp; safety <a href="/">Account</a>
      </header>
      <section>
        <h1>Review desk</h1>
        <button onClick={() => run("queue")}>Load queues</button>
        <p role="status">{msg}</p>
        <label>
          Member ID
          <input
            value={id}
            onChange={(e) => {
              pick(e.target.value);
              show(undefined);
            }}
          />
        </label>
        {lookup(id)}
        <label>
          Decision reason
          <select value={reason} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose a reason</option>
            {[
              "Scam",
              "Harassment",
              "Impersonation",
              "Underage",
              "Policy violation",
              "Review cleared",
              "Appeal upheld",
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {info && (
          <article>
            <h2>
              {info.status} · risk {info.risk.points}/100
            </h2>
            <p>
              30 days. Engagement rates are context only. Never penalize a
              declined conversation.
            </p>
            {Object.entries(info.risk)
              .filter(([k]) => k !== "id")
              .map(([k, v]) => (
                <div className="row" key={k}>
                  {k}
                  <strong>{v}</strong>
                </div>
              ))}
            {decide("ban", id)}
            {decide("shadow", id)}
            {decide("unban", id)}
            {info.badges.map((b) => (
              <div key={b.id}>
                {b.badge} {decide("revoke", id, b.id)}
              </div>
            ))}
          </article>
        )}
        {q && (
          <>
            <h2>Reports</h2>
            {q.reports.map((r) => (
              <article key={r.id}>
                {r.evidence}
                {lookup(r.subjectId)}
                {decide("resolve", r.subjectId, r.id)}
                {decide("dismiss", r.subjectId, r.id)}
              </article>
            ))}
            <h2>Appeals and risk flags</h2>
            {q.signals.map((r) => (
              <article key={r.id}>
                {r.kind} · {r.detail}
                {lookup(r.subject)}
                {decide("appeal", r.subject, r.id)}
              </article>
            ))}
            <h2>Manual photo review</h2>
            {q.media.map((r) => (
              <article key={r.id}>
                <img src={"/api/admin?id=" + r.id} alt="Awaiting review" />
                {lookup(r.ownerId)}
                {decide("approve", r.ownerId, r.id)}
                {decide("reject", r.ownerId, r.id)}
              </article>
            ))}
            <h2>Audit log</h2>
            {q.audit.map((r) => (
              <article key={r.id}>
                {r.createdAt} · {r.detail} · {r.actor || "Automatic"} →{" "}
                {r.subject}
              </article>
            ))}
          </>
        )}
      </section>
    </main>
  );
}
