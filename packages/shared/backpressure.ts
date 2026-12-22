export const DATABASE_POOL_WAIT_SECONDS = 3;

export function boundedPoolUrl(value: string) {
  const url = new URL(value);
  const configured = Number(url.searchParams.get("pool_timeout"));
  if (
    !Number.isFinite(configured) ||
    configured <= 0 ||
    configured > DATABASE_POOL_WAIT_SECONDS
  )
    url.searchParams.set("pool_timeout", String(DATABASE_POOL_WAIT_SECONDS));
  return url.toString();
}

export function poolSaturatedResponse() {
  return Response.json(
    {},
    {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store",
        "Retry-After": String(DATABASE_POOL_WAIT_SECONDS),
      },
    },
  );
}

export function configuredPoolCapacity(urls: Array<string | undefined>) {
  const limits = urls.flatMap((value) => {
    if (!value) return [];
    const parsed = Number(new URL(value).searchParams.get("connection_limit"));
    return Number.isSafeInteger(parsed) && parsed > 0 ? [parsed] : [];
  });
  return Math.max(1, Math.min(4, ...(limits.length ? limits : [4])));
}

type Waiting<T> = {
  run: () => Promise<T | Response>;
  resolve: (result: T | Response) => void;
  timer: ReturnType<typeof setTimeout>;
};

export function createRequestGate(
  activeLimit: number,
  queueLimit = 16,
  maxWaitMs = 2500,
) {
  let active = 0;
  const queue: Waiting<unknown>[] = [];
  const start = (
    run: () => Promise<unknown | Response>,
    resolve: (result: unknown | Response) => void,
  ) => {
    active++;
    void run()
      .then(resolve, () => resolve(poolSaturatedResponse()))
      .finally(() => {
        active--;
        const next = queue.shift();
        if (next) {
          clearTimeout(next.timer);
          start(next.run, next.resolve);
        }
      });
  };
  return function gated<T>(
    run: () => Promise<T | Response>,
  ): Promise<T | Response> {
    if (active < activeLimit)
      return new Promise((resolve) =>
        start(run, resolve as (result: unknown | Response) => void),
      );
    if (queue.length >= queueLimit)
      return Promise.resolve(poolSaturatedResponse());
    return new Promise((resolve) => {
      const waiting: Waiting<T> = {
        run,
        resolve,
        timer: setTimeout(() => {
          const index = queue.indexOf(waiting as Waiting<unknown>);
          if (index !== -1) queue.splice(index, 1);
          resolve(poolSaturatedResponse());
        }, maxWaitMs),
      };
      queue.push(waiting as Waiting<unknown>);
    });
  };
}
