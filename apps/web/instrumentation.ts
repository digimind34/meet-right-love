export async function register() {
  if (process.env.SENTRY_DSN && process.env.NEXT_RUNTIME === "nodejs") {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      beforeSend: (e) => ({
        type: e.type,
        event_id: e.event_id,
        level: "error",
        message: "Application error",
        timestamp: e.timestamp,
      }),
    });
  }
}
export async function onRequestError() {
  if (!process.env.SENTRY_DSN) {
    console.error("application_error");
    return;
  }
  if (process.env.SENTRY_DSN) {
    const s = await import("@sentry/nextjs");
    s.captureMessage("Application error", "error");
  }
}
