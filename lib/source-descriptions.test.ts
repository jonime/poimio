import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeApprovedCandidate } from "./source-descriptions";

const database = "http://127.0.0.1:54321";
const candidate = {
  origin: "manual",
  source_id: null,
  name: "Example channel",
  feed_url: "https://youtube.com/feed",
  site_url: null,
  language: "en",
  kind: "youtube",
  sample_titles: ["  Recent video  ", " ", "x".repeat(210)],
};
const source = { id: "source-id", description: null };
const completed = {
  status: "completed",
  error: null,
  output: [
    {
      type: "message",
      status: "completed",
      content: [{ type: "output_text", text: "A channel." }],
    },
  ],
};
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

function client() {
  return createClient(database, "test-key", {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe("describeApprovedCandidate", () => {
  it("generates from candidate titles and only saves if still active and undescribed", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(candidate))
      .mockResolvedValueOnce(Response.json(source))
      .mockResolvedValueOnce(Response.json(completed))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await describeApprovedCandidate(client(), "candidate-id", "openai-key");
    const request = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body));
    expect(JSON.parse(request.input.split("\n")[1])).toEqual({
      name: candidate.name,
      host: "youtube.com",
      language: "en",
      kind: "youtube",
      titles: ["Recent video", "x".repeat(200)],
    });
    const [url, options] = fetchMock.mock.calls[3] ?? [];
    const update = new URL(String(url));
    expect(update.searchParams.get("id")).toBe("eq.source-id");
    expect(update.searchParams.get("description")).toBe("is.null");
    expect(update.searchParams.get("is_active")).toBe("eq.true");
    expect(JSON.parse(String(options?.body))).toEqual({
      description: "A channel.",
      description_generated_at: expect.any(String),
    });
  });

  it.each([
    { candidate, source: { ...source, description: "Already described." } },
    { candidate: { ...candidate, sample_titles: [" "] }, source },
  ])("skips already described sources and empty titles", async (input) => {
    fetchMock
      .mockResolvedValueOnce(Response.json(input.candidate))
      .mockResolvedValueOnce(Response.json(input.source));
    await describeApprovedCandidate(client(), "candidate-id", "openai-key");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("looks up catalog sources by ID when their feed URL differs from the normalized candidate", async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ ...candidate, origin: "catalog", source_id: "source-id" }),
      )
      .mockResolvedValueOnce(Response.json({ ...source, description: "Already described." }));
    await describeApprovedCandidate(client(), "candidate-id", "openai-key");
    const url = new URL(String(fetchMock.mock.calls[1]?.[0]));
    expect(url.searchParams.get("id")).toBe("eq.source-id");
    expect(url.searchParams.has("feed_url")).toBe(false);
  });

  it("does not write when generation fails", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(candidate))
      .mockResolvedValueOnce(Response.json(source))
      .mockResolvedValueOnce(Response.json({ ...completed, status: "incomplete" }));
    await expect(describeApprovedCandidate(client(), "candidate-id", "openai-key")).rejects.toThrow(
      "invalid source description",
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
