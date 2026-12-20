import { allowedEvents } from "@mrl/shared";
export async function track(event: (typeof allowedEvents)[number]) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  const { default: ph } = await import("posthog-js");
  if (!ph.__loaded)
    ph.init(key, {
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
              ...e,
              properties: { distinct_id: e.properties.distinct_id, token: key },
            }
          : null,
    });
  ph.capture(event);
}
