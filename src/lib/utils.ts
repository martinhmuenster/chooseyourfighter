// Deterministic 32-bit string hash. Used by the mock LLM provider to derive
// stable stats/capability/damage from fighter names and move text.
export function hashString(str: string): number {
  let h = 0;
  for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

// True in local development or when running against the mock LLM.
// Note: LLM_PROVIDER is server-only, so on the client this is just NODE_ENV.
export const isDev =
  process.env.LLM_PROVIDER === "mock" || process.env.NODE_ENV === "development";

// Fisher-Yates shuffle, then take the first `count`. `rng` is injectable so
// tests can force a deterministic sample.
export function sampleDistinct<T>(items: T[], count: number, rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}
