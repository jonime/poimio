import { isRecord } from "./openai-response.ts";

export interface WebSearchSite {
  name: string;
  site_url: string;
  reason: string;
}

export function parseWebSearchResponse(payload: unknown): WebSearchSite[] | null {
  if (
    !isRecord(payload) ||
    payload.status !== "completed" ||
    payload.error != null ||
    !Array.isArray(payload.output)
  )
    return null;
  let message: string | null = null;
  for (const record of payload.output) {
    if (!isRecord(record)) return null;
    if (record.type === "reasoning") continue;
    if (record.type === "web_search_call" && record.status === "completed") continue;
    if (
      record.type !== "message" ||
      record.status !== "completed" ||
      message !== null ||
      !Array.isArray(record.content) ||
      record.content.length !== 1
    )
      return null;
    const content = record.content[0];
    if (!isRecord(content) || content.type !== "output_text" || typeof content.text !== "string")
      return null;
    message = content.text;
  }
  if (message === null) return null;
  let result: unknown;
  try {
    result = JSON.parse(message);
  } catch {
    return null;
  }
  if (
    !isRecord(result) ||
    Object.keys(result).length !== 1 ||
    !Array.isArray(result.sites) ||
    result.sites.length > 10
  )
    return null;
  const sites: WebSearchSite[] = [];
  for (const site of result.sites) {
    if (
      !isRecord(site) ||
      Object.keys(site).sort().join(",") !== "name,reason,site_url" ||
      typeof site.name !== "string" ||
      typeof site.site_url !== "string" ||
      typeof site.reason !== "string"
    )
      return null;
    if (!site.name.trim() || site.name.length > 80 || site.reason.length > 200) continue;
    try {
      const url = new URL(site.site_url);
      if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password)
        continue;
    } catch {
      continue;
    }
    sites.push({ name: site.name, site_url: site.site_url, reason: site.reason });
  }
  return sites;
}
