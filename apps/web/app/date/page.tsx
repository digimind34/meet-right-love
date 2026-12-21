"use client";
import { useState, useEffect } from "react";
export default function DatePage() {
  const [plan, setPlan] = useState<{
      name: string;
      time: string;
      venue: string;
      image: string;
      expiresAt: string;
    }>(),
    [error, setError] = useState(false);
  async function check() {
    try {
      const r = await fetch("/api/date", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: location.hash.slice(1) }),
      });
      if (!r.ok) throw Error();
      setPlan(await r.json());
      setError(false);
    } catch {
      setPlan(undefined);
      setError(true);
    }
  }
  useEffect(() => {
    if (plan) {
      const t = setTimeout(check, 15000);
      return () => clearTimeout(t);
    }
  }, [plan]);
  const stamp = (ms: number) =>
    new Date(ms).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const at = plan ? Date.parse(plan.time) + 3600000 : 0;
  const calendar = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Meet Right Love//Check in//EN",
    "BEGIN:VEVENT",
    "UID:" + at + "@mrl",
    "DTSTAMP:" + stamp(Date.now()),
    "DTSTART:" + stamp(at),
    "DTEND:" + stamp(at + 900000),
    "SUMMARY:Check in with your friend",
    "BEGIN:VALARM",
    "TRIGGER:PT0M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Check in",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  return (
    <main>
      <section className="card">
        <h2>Private date plan</h2>
        {plan ? (
          <>
            <img
              width="150"
              alt="Match"
              src={"data:image/jpeg;base64," + plan.image}
            />
            <h3>{plan.name}</h3>
            <p>
              {new Date(plan.time).toLocaleString()} · {plan.venue}
            </p>
            <p>Check in an hour after the planned start.</p>
            <a
              download="check-in.ics"
              href={
                "data:text/calendar;charset=utf-8," +
                encodeURIComponent(calendar)
              }
            >
              Save a calendar reminder
            </a>
            <p>
              Private link expires {new Date(plan.expiresAt).toLocaleString()}.
            </p>
          </>
        ) : (
          <>
            <p>A friend shared a plan with you. Please keep it private.</p>
            <button onClick={check}>Reveal details</button>
            {error && <p>Link expired, revoked or temporarily unavailable.</p>}
          </>
        )}
      </section>
    </main>
  );
}
