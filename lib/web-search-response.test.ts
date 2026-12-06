import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWebSearchResponse } from "./web-search-response.ts";

const site = { name: "Example", site_url: "https://example.com", reason: "Relevant" };
const message = (text: string) => ({
  type: "message",
  status: "completed",
  content: [{ type: "output_text", text }],
});
const payload = (output: unknown[]) => ({ status: "completed", output });

describe("parseWebSearchResponse", () => {
  it("parses the sanitized live response", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("./fixtures/web-search-response.json", import.meta.url), "utf8"),
    );
    expect(parseWebSearchResponse(fixture)).toHaveLength(6);
  });
  it("accepts completed search records and drops invalid individual sites", () => {
    expect(
      parseWebSearchResponse(
        payload([
          { type: "reasoning" },
          { type: "web_search_call", status: "completed" },
          message(
            JSON.stringify({
              sites: [
                site,
                { ...site, site_url: "file:///tmp/x" },
                { ...site, name: "x".repeat(81) },
              ],
            }),
          ),
        ]),
      ),
    ).toEqual([site]);
  });
  it("rejects incomplete or unexpected responses and invalid JSON", () => {
    expect(parseWebSearchResponse({ status: "incomplete", output: [] })).toBeNull();
    expect(
      parseWebSearchResponse(payload([{ type: "web_search_call", status: "in_progress" }])),
    ).toBeNull();
    expect(parseWebSearchResponse(payload([{ type: "other" }]))).toBeNull();
    expect(parseWebSearchResponse(payload([message("{")]))).toBeNull();
    expect(
      parseWebSearchResponse(payload([message('{"sites":[]}'), message('{"sites":[]}')])),
    ).toBeNull();
  });
});
