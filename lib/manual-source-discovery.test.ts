import { beforeEach, describe, expect, it, vi } from "vitest";
import { discoverManualSource, findFeedLink } from "./manual-source-discovery";
import { fetchPublicUrl } from "./public-http";

vi.mock("./public-http", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./public-http")>()),
  fetchPublicUrl: vi.fn(),
}));
const fetchMock = vi.mocked(fetchPublicUrl);
function response(body: string, url: string) {
  return {
    response: { status: 200, body: new TextEncoder().encode(body) },
    finalUrl: url,
    redirected: false,
  } as Awaited<ReturnType<typeof fetchPublicUrl>>;
}
const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>Example</title><link>https://example.com</link><description>Example feed</description><language>fi-FI</language></channel></rss>`;
beforeEach(() => fetchMock.mockReset());
describe("manual source discovery", () => {
  it("resolves advertised feeds relative to the final page URL", () => {
    expect(
      findFeedLink(
        '<head><link rel="alternate" type="application/rss+xml" href="../feed?a=1&amp;b=2"></head>',
        "https://example.com/news/page",
      ),
    ).toBe("https://example.com/feed?a=1&b=2");
  });
  it("ignores script content and finds advertised feeds after head", () => {
    const html = `<head><script>const text = '<link rel="alternate" type="application/rss+xml" href="https://wrong.example/feed">';</script></head><body><link rel="alternate" type="application/atom+xml" href="/videos"></body>`;
    expect(findFeedLink(html, "https://example.com/")).toBe("https://example.com/videos");
  });
  it("ignores feed links inside comments", () => {
    const html = `<head><!-- <link rel="alternate" type="application/rss+xml" href="/comment-feed"> --></head>`;
    expect(findFeedLink(html, "https://example.com/")).toBeNull();
  });
  it("fetches the discovered feed and allows an empty feed", async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        '<head><link rel="alternate" type="application/rss+xml" href="/feed"></head>',
        "https://example.com/site",
      ),
    );
    fetchMock.mockResolvedValueOnce(response(feed, "https://example.com/feed"));
    const result = await discoverManualSource("https://example.com/site");
    expect(result).toMatchObject({
      feedUrl: "https://example.com/feed",
      name: "Example",
      language: "fi",
      kind: "rss",
      sampleTitles: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("requires an advertised feed when a website is supplied", async () => {
    fetchMock.mockResolvedValueOnce(response("<html><head></head></html>", "https://example.com/"));
    await expect(discoverManualSource("https://example.com")).rejects.toThrow("feed_not_found");
  });
  it("propagates blocked destination errors", async () => {
    fetchMock.mockRejectedValueOnce(new Error("internal destination blocked"));
    await expect(discoverManualSource("http://127.0.0.1/")).rejects.toThrow(
      "internal destination blocked",
    );
  });
  it("converts a YouTube channel ID into its feed URL", async () => {
    const id = "UCy0tKL1T7wFoYcxCe0xjN6Q";
    const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
    fetchMock.mockResolvedValueOnce(response(feed, url));
    expect(await discoverManualSource(`https://www.youtube.com/channel/${id}`)).toMatchObject({
      feedUrl: url,
      kind: "youtube",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(url);
  });
  it("resolves a YouTube handle using its advertised feed", async () => {
    const feedUrl = "https://www.youtube.com/feeds/videos.xml?channel_id=UCy0tKL1T7wFoYcxCe0xjN6Q";
    fetchMock.mockResolvedValueOnce(
      response(
        `<head><link rel="alternate" type="application/atom+xml" href="${feedUrl}"></head>`,
        "https://www.youtube.com/@example",
      ),
    );
    fetchMock.mockResolvedValueOnce(response(feed, feedUrl));
    expect(await discoverManualSource("https://www.youtube.com/@example")).toMatchObject({
      feedUrl,
      kind: "youtube",
    });
  });
});
