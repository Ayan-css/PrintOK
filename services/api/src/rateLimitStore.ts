/** An express-rate-limit store backed by the RateLimitWindow Durable Object. */
export function durableRateLimitStore(namespace: any, name: string) {
  let windowMs = 60_000;
  const stub = (key: string) => namespace.getByName(`${name}:${key}`);
  return {
    init(options: { windowMs: number }) { windowMs = options.windowMs; },
    async increment(key: string) {
      const { totalHits, resetAt } = await stub(key).hit(windowMs);
      return { totalHits, resetTime: new Date(resetAt) };
    },
    decrement: (key: string): Promise<void> => stub(key).undo(),
    resetKey: (key: string): Promise<void> => stub(key).reset(),
  };
}
