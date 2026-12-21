export type Metrics = {
  reports: number;
  conversations: number;
  first: number;
  replies: number;
  matches: number;
  twoWay: number;
  photos: number;
  passed: number;
  devices: number;
  scams: number;
  rings: number;
  age: number;
};
export function score(x: Metrics, c: Metrics) {
  const rate = (n: number, d: number, cn: number, cd: number) =>
    Math.round((1000 * (n + 10 * (cd ? cn / cd : 0))) / (d + 10)) / 1000;
  const reportRate = rate(
    x.reports,
    x.conversations,
    c.reports,
    c.conversations,
  );
  const responseRate = rate(x.replies, x.first, c.replies, c.first);
  const exchangeRate = rate(x.twoWay, x.matches, c.twoWay, c.matches);
  const photoPass = rate(x.passed, x.photos, c.passed, c.photos);
  // Engagement is descriptive. Declining or ignoring an introduction cannot add risk.
  const evidence =
    x.scams + x.reports + x.rings + x.devices + x.photos - x.passed;
  const points = evidence
    ? Math.min(
        100,
        Math.round(
          50 * Math.min(1, reportRate) +
            Math.min(25, x.scams * 10) +
            Math.min(10, x.devices * 3) +
            Math.min(20, x.rings * 10) +
            (x.photos > x.passed ? 15 * (1 - photoPass) : 0) +
            (x.age < 7 ? 3 : 0),
        ),
      )
    : 0;
  return { ...x, reportRate, responseRate, exchangeRate, photoPass, points };
}
export function scam(text: string, rapid: boolean) {
  const t = text.normalize("NFKC").toLowerCase();
  if (
    /\b(send|wire|transfer|lend|pay|buy)\b.{0,45}(money|cash|crypto|gift card|bitcoin|naira|dollars|\$|₦|e-transfer)/i.test(
      t,
    )
  )
    return "payment";
  if (
    rapid &&
    /(https?:\/\/|wa\.me|t\.me|whatsapp|telegram|signal\.me)/i.test(t)
  )
    return "off-platform";
  return "";
}
