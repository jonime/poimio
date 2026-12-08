export const DEMO_API_URLS = ["http://127.0.0.1:55421", "http://localhost:55421"];
const PORT_OFFSET = 1100;

/** Derives the isolated demo stack config from the dev config: new project id, shifted ports. */
export function demoConfig(base: string): string {
  return base
    .replace(/^project_id = ".*"$/mu, 'project_id = "poimio-demo"')
    .replace(
      /^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)\s*$/gmu,
      (_match, prefix: string, port: string) => `${prefix}${Number(port) + PORT_OFFSET}`,
    );
}

export function requireDemoSupabaseUrl(value: string): URL {
  const url = new URL(value);
  if (!DEMO_API_URLS.includes(url.origin)) {
    throw new Error("The demo reset is restricted to the isolated demo Supabase on port 55421");
  }
  return url;
}

export const DEMO_USER_EMAIL = "demo@poimio.test";
export const DEMO_USER_PASSWORD = "demo-account-local-only";

const HOUR_MS = 3_600_000;
export const DEMO_NEWEST_ITEM_AGE_MS = HOUR_MS;

/** One constant offset keeps the selection's relative ages while making its newest item recent. */
export function demoDateOffsetMs(newestPublishedMs: number, nowMs: number): number {
  return nowMs - DEMO_NEWEST_ITEM_AGE_MS - newestPublishedMs;
}

export function shiftIso(value: unknown, offsetMs: number): unknown {
  if (typeof value !== "string") return value;
  return new Date(Date.parse(value) + offsetMs).toISOString();
}
