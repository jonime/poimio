import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { parseLabelJsonLines, validateLabelSet } from "../lib/evaluation-labels.ts";
import {
  type EvaluationSnapshotManifest,
  parseJsonLines,
  type SnapshotRow,
  validateSnapshotData,
} from "../lib/evaluation-snapshot.ts";
import {
  buildInterestMap,
  cosineSimilarity,
  type InterestMap,
  type InterestMapLike,
  normalizedMean,
} from "../lib/interest-map-core.ts";
import { parseOnboardingCatalog } from "../lib/onboarding-topics.ts";
import { requireDefined } from "../lib/required.ts";

if (process.env.CI) throw new Error("interest-map check must not run in CI");
const root = resolve(import.meta.dirname, "..");
const read = (path: string) => readFile(resolve(root, path), "utf8");
const [
  manifestText,
  sourcesText,
  itemsText,
  meansText,
  labelsText,
  personasText,
  catalogText,
  configText,
] = await Promise.all([
  read("evaluation/snapshot/manifest.json"),
  read("evaluation/snapshot/sources.jsonl"),
  read("evaluation/snapshot/items.jsonl"),
  read("evaluation/snapshot/means.jsonl"),
  read("evaluation/labels/qwen_qwen3.8-27b.jsonl"),
  read("evaluation/personas.json"),
  read("lib/onboarding-topics.json"),
  read("evaluation/config.json"),
]);
const manifest = JSON.parse(manifestText) as EvaluationSnapshotManifest;
const sources = parseJsonLines<SnapshotRow>(sourcesText, "sources");
const items = parseJsonLines<SnapshotRow>(itemsText, "items");
const means = parseJsonLines<SnapshotRow>(meansText, "means");
validateSnapshotData({ manifest, sources, items, means });
if (manifest.provisional) throw new Error("Snapshot must be final");
const manifestHash = createHash("sha256").update(manifestText).digest("hex");
const config = JSON.parse(configText) as { snapshotManifestHash: string };
if (config.snapshotManifestHash !== manifestHash)
  throw new Error("Snapshot manifest hash differs from evaluation config");
const personas = JSON.parse(personasText) as { id: string; description: string }[];
const labels = parseLabelJsonLines(labelsText);
const labelItems = items.map((row) => ({
  id: String(row.id),
  title: String(row.title),
  summary: String(row.summary),
  language: row.language as "fi" | "en",
}));
const labelSet = validateLabelSet({ personas, items: labelItems, labels });
if (labelSet.provisional) throw new Error("Labels must be final");
function vector(value: unknown): number[] {
  const result = Array.isArray(value)
    ? value.map(Number)
    : typeof value === "string"
      ? value.slice(1, -1).split(",").map(Number)
      : [];
  if (result.length !== 512 || result.some((entry) => !Number.isFinite(entry)))
    throw new Error("Invalid embedding");
  return result;
}
const meanByLanguage = new Map(means.map((row) => [String(row.language), vector(row.mean)]));
function centered(value: number[], language: string): number[] {
  const mean = requireDefined(meanByLanguage.get(language), `mean ${language}`);
  return value.map((entry, i) => entry - requireDefined(mean[i], "mean dimension"));
}
const sourceNames = new Map(sources.map((source) => [String(source.id), String(source.name)]));
const feedbackIds = new Set(manifest.windows.feedback.itemIds);
const likes: (InterestMapLike & { publishedAt: string })[] = items
  .filter((row) => feedbackIds.has(String(row.id)))
  .map((row) => ({
    id: String(row.id),
    title: String(row.title),
    url: String(row.url),
    source: requireDefined(sourceNames.get(String(row.source_id)), "source"),
    language: row.language as "fi" | "en",
    vector: normalizedMean([centered(vector(row.embedding), String(row.language))]),
    publishedAt: String(row.published_at),
  }))
  .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
const topics = parseOnboardingCatalog(JSON.parse(catalogText)).topics.map((topic) => ({
  id: topic.id,
  label: topic.label,
  vector: normalizedMean([centered(topic.embedding_fi, "fi"), centered(topic.embedding_en, "en")]),
}));
const byPersona = new Map(
  personas.map((persona) => [
    persona.id,
    likes
      .filter((like) =>
        labels.some(
          (label) => label.personaId === persona.id && label.itemId === like.id && label.relevant,
        ),
      )
      .slice(0, 50),
  ]),
);
const cases: { id: string; members: string[]; likes: InterestMapLike[] }[] = personas.map(
  (persona) => ({
    id: persona.id,
    members: [persona.id],
    likes: requireDefined(byPersona.get(persona.id), "persona"),
  }),
);
for (const members of [
  ["ai-software", "finnish-sports"],
  ["cars-engineering", "science-space"],
]) {
  const left = requireDefined(byPersona.get(requireDefined(members[0], "member")), "left");
  const right = requireDefined(byPersona.get(requireDefined(members[1], "member")), "right");
  const selected: InterestMapLike[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.max(left.length, right.length) && selected.length < 50; i++)
    for (const candidate of [left[i], right[i]])
      if (candidate && !seen.has(candidate.id) && selected.length < 50) {
        selected.push(candidate);
        seen.add(candidate.id);
      }
  cases.push({ id: members.join("+"), members, likes: selected });
}
const expected = new Map([
  ["ai-software", "AI and software"],
  ["cars-engineering", "Cars and machines"],
  ["science-space", "Science and space"],
  ["finnish-sports", "Finnish sports"],
]);
function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function preview(map: InterestMap): string {
  const colors = ["#126ca1", "#b64430", "#3d7929", "#8a439d", "#9b6811"];
  const dots = map.points
    .map(
      (point) =>
        `<circle cx="${(point.x * 700).toFixed(2)}" cy="${(point.y * 700).toFixed(2)}" r="5" fill="${colors[point.group ?? 0]}" stroke="${point.language === "fi" ? "#111" : "none"}"><title>${escapeXml(point.title)}</title></circle>`,
    )
    .join("");
  const groupLabels = map.groups
    .map((group) => {
      const points = map.points.filter((point) => point.group === group.index);
      const xs = points.map((point) => point.x).sort((a, b) => a - b);
      const ys = points.map((point) => point.y).sort((a, b) => a - b);
      const x = requireDefined(xs[Math.floor(xs.length / 2)], "x") * 700;
      const y = requireDefined(ys[Math.floor(ys.length / 2)], "y") * 700;
      return `<text x="${x}" y="${y}" text-anchor="middle" style="font: bold 15px sans-serif; paint-order: stroke; stroke: white; stroke-width: 5px; stroke-linejoin: round">${escapeXml(group.label)}</text>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 700"><rect width="700" height="700" fill="white"/>${dots}${groupLabels}</svg>\n`;
}
const directory = resolve(root, "evaluation/interest-map");
await mkdir(resolve(directory, "previews"), { recursive: true });
const results = [];
for (const threshold of [0.2, 0.25, 0.3]) {
  const caseResults = [];
  for (const item of cases) {
    const map = buildInterestMap({ likes: item.likes, preferences: [], topics, threshold });
    const groups = map.groups.map((group) => {
      const members = map.points
        .filter((point) => point.group === group.index)
        .map(
          (point) =>
            requireDefined(
              item.likes.find((like) => like.id === point.id),
              "like",
            ).vector,
        );
      const centroid = normalizedMean(members);
      return {
        index: group.index,
        size: group.size,
        label: group.label_source === "topic" ? group.label : null,
        label_source: group.label_source,
        topic_cosines: topics.map((topic) => ({
          topic: topic.label,
          cosine: cosineSimilarity(centroid, topic.vector),
        })),
      };
    });
    caseResults.push({ id: item.id, members: item.members, groups });
    await writeFile(
      resolve(directory, "previews", `${item.id}-${threshold.toFixed(2)}.svg`),
      preview(map),
    );
  }
  const singles = caseResults
    .filter((item) => item.members.length === 1)
    .filter((item) =>
      [...item.groups]
        .sort((a, b) => b.size - a.size)[0]
        ?.label?.split(" · ")
        .includes(
          requireDefined(expected.get(requireDefined(item.members[0], "member")), "persona topic"),
        ),
    ).length;
  const composites = caseResults
    .filter((item) => item.members.length === 2)
    .every((item) =>
      item.members.every((member) =>
        item.groups.some((group) =>
          group.label?.split(" · ").includes(requireDefined(expected.get(member), "persona topic")),
        ),
      ),
    );
  results.push({
    threshold,
    singles,
    composites,
    qualifies: singles >= 3 && composites,
    cases: caseResults,
  });
}
const chosen = [...results].reverse().find((result) => result.qualifies)?.threshold ?? null;
const timingLikes = likes.slice(0, 200);
const preferences = likes
  .slice(200, 220)
  .map((item) => ({ id: item.id, label: "Preference", vector: item.vector }));
const timings: number[] = [];
for (let run = 0; run < 5; run++) {
  const start = performance.now();
  buildInterestMap({ likes: timingLikes, preferences, topics, threshold: chosen ?? 0.3 });
  timings.push(performance.now() - start);
}
const medianMs = requireDefined([...timings].sort((a, b) => a - b)[2], "median");
const previous = await readFile(resolve(directory, "summary.json"), "utf8")
  .then(
    (text) =>
      JSON.parse(text) as {
        results?: unknown;
        chosenThreshold?: number | null;
        visualVerdicts?: unknown;
      },
  )
  .catch(() => null);
const visualVerdicts =
  previous?.chosenThreshold === chosen &&
  JSON.stringify(previous?.results) === JSON.stringify(results)
    ? (previous.visualVerdicts ?? null)
    : null;
const summary = {
  snapshotManifestHash: manifestHash,
  labelSetHash: labelSet.hash,
  results,
  chosenThreshold: chosen,
  visualVerdicts,
  timing: { milliseconds: timings, medianMs },
};
await writeFile(resolve(directory, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      chosen,
      results: results.map(({ threshold, singles, composites, qualifies }) => ({
        threshold,
        singles,
        composites,
        qualifies,
      })),
      medianMs,
    },
    null,
    2,
  ),
);
if (chosen === null) throw new Error("No threshold qualifies; stop and discuss");
if (medianMs >= 1500) throw new Error("Median exceeds 1.5 seconds; retry with 200 epochs");
