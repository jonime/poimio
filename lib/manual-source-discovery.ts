import { detectFormat, parseFeed } from "./normalize/parse.ts";
import { decodeEntities } from "./normalize/text.ts";
import { fetchPublicUrl } from "./public-http.ts";
import { normalizeSourceFeedUrl } from "./source-discovery.ts";

export type ManualSource = {
  feedUrl: string;
  siteUrl: string | null;
  name: string;
  language: "fi" | "en" | null;
  kind: "rss" | "youtube";
  sampleTitles: string[];
};

function attributes(tag: string): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    result[(match[1] ?? "").toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return result;
}

export function findFeedLink(html: string, base: string): string | null {
  const head = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    if (!attrs.rel?.toLowerCase().split(/\s+/).includes("alternate")) continue;
    if (!/^(application\/(rss|atom)\+xml)$/i.test(attrs.type ?? "") || !attrs.href) continue;
    try {
      return new URL(attrs.href, base).href;
    } catch {
      return null;
    }
  }
  return null;
}

async function get(url: string): Promise<{ body: string; url: string }> {
  const result = await fetchPublicUrl(url, {
    signal: AbortSignal.timeout(15_000),
    maxBytes: 5 * 1024 * 1024,
    userAgent: "poimio/0.1 (source discovery)",
    headers: { "Accept-Encoding": "identity" },
  });
  if (result.response.status < 200 || result.response.status >= 300)
    throw new Error("fetch_failed");
  return { body: new TextDecoder().decode(result.response.body), url: result.finalUrl };
}

function language(body: string): "fi" | "en" | null {
  const lang =
    body.match(/<language\b[^>]*>\s*([^<]+)/i)?.[1] ??
    body.match(/<(?:feed|html)\b[^>]*\b(?:xml:)?lang\s*=\s*["']([^"']+)/i)?.[1];
  const primary = lang?.trim().toLowerCase().split(/[-_]/)[0];
  return primary === "fi" || primary === "en" ? primary : null;
}

export async function discoverManualSource(input: string): Promise<ManualSource> {
  const inputUrl = new URL(normalizeSourceFeedUrl(input));
  const youtube =
    inputUrl.hostname === "youtube.com" ||
    inputUrl.hostname === "www.youtube.com" ||
    inputUrl.hostname === "m.youtube.com";
  const channelId = youtube
    ? inputUrl.pathname.match(/^\/channel\/(UC[\w-]{22})\/?$/)?.[1]
    : undefined;
  const initialUrl = channelId
    ? `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
    : inputUrl.href;
  let page = await get(initialUrl);
  let siteUrl: string | null = null;
  let websiteLanguage: "fi" | "en" | null = null;
  if (!detectFormat(page.body)) {
    siteUrl = page.url;
    websiteLanguage = youtube ? null : language(page.body);
    const feed = findFeedLink(page.body, page.url);
    if (!feed) throw new Error("feed_not_found");
    page = await get(feed);
  }
  if (!detectFormat(page.body)) throw new Error("invalid_feed");
  const parsed = await parseFeed(page.body);
  const feedUrl = normalizeSourceFeedUrl(page.url);
  const feedHost = new URL(feedUrl).hostname;
  return {
    feedUrl,
    siteUrl,
    name: parsed.title.trim().slice(0, 80),
    language: language(page.body) ?? websiteLanguage,
    kind:
      (feedHost === "youtube.com" || feedHost === "www.youtube.com") &&
      new URL(feedUrl).pathname === "/feeds/videos.xml"
        ? "youtube"
        : "rss",
    sampleTitles: parsed.items.slice(0, 5).map((item) => item.title),
  };
}
