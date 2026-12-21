import { allowedEvents } from "@mrl/shared";
export async function track(event: (typeof allowedEvents)[number]) {
  if (
    !allowedEvents.includes(event) ||
    document.cookie.split("; ").every((x) => x !== "mrl_analytics=yes")
  )
    return;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "development")
      console.info("analytics", event);
    return;
  }
  const { default: ph } = await import("posthog-js");
  if (!ph.__loaded)
    ph.init(key, {
      persistence: "memory",
      disable_external_dependency_loading: true,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      person_profiles: "never",
      ip: false,
      disable_surveys: true,
      before_send: (e) =>
        e && allowedEvents.some((name) => name === e.event)
          ? {
              uuid: e.uuid,
              event: e.event,
              properties: { distinct_id: e.properties.distinct_id, token: key },
            }
          : null,
    });
  ph.capture(event);
}
