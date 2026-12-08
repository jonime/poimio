import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeApprovedCandidate, describeExistingSource } from "./source-descriptions";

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

describe("describeExistingSource", () => {
  const existing = {
    ...candidate,
    id: "source-id",
    description: "Old text.",
    description_generated_at: null,
  };
  it("replaces a description using recent items and guards concurrent changes", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(existing))
      .mockResolvedValueOnce(Response.json([{ title: " Recent " }]))
      .mockResolvedValueOnce(Response.json(completed))
      .mockResolvedValueOnce(Response.json({ id: "source-id" }));
    await describeExistingSource(client(), "source-id", "openai-key");
    const request = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body));
    expect(JSON.parse(request.input.split("\n")[1]).titles).toEqual(["Recent"]);
    const url = new URL(String(fetchMock.mock.calls[3]?.[0]));
    expect(url.searchParams.get("description")).toBe("eq.Old text.");
    expect(url.searchParams.get("description_generated_at")).toBe("is.null");
    expect(url.searchParams.get("is_active")).toBe("eq.true");
  });
  it("uses approved candidate sample titles if there are no usable items", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(existing))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ sample_titles: ["Sample"] }))
      .mockResolvedValueOnce(Response.json(completed))
      .mockResolvedValueOnce(Response.json({ id: "source-id" }));
    await describeExistingSource(client(), "source-id", "openai-key");
    expect(
      JSON.parse(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body)).input.split("\n")[1])
        .titles,
    ).toEqual(["Sample"]);
  });
  it("reports missing titles without calling OpenAI or changing the old description", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(existing))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(Response.json(null));
    await expect(describeExistingSource(client(), "source-id", "key")).rejects.toThrow("no_titles");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it("reports a concurrent update without overwriting it", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(existing))
      .mockResolvedValueOnce(Response.json([{ title: "Title" }]))
      .mockResolvedValueOnce(Response.json(completed))
      .mockResolvedValueOnce(Response.json(null));
    await expect(describeExistingSource(client(), "source-id", "key")).rejects.toThrow("changed");
  });
  it("leaves the old description untouched when generation fails", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(existing))
      .mockResolvedValueOnce(Response.json([{ title: "Title" }]))
      .mockResolvedValueOnce(Response.json({ ...completed, status: "incomplete" }));
    await expect(describeExistingSource(client(), "source-id", "key")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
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
