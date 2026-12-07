export const DEMO_MANIFEST_SCHEMA_VERSION = 1;

export const REQUIRED_HERO_ROLES = [
  "liked-story",
  "cross-language-match",
  "same-story-en",
  "ai-description",
  "not-interested",
  "seen-video",
  "tuning-more",
  "tuning-less",
  "video",
] as const;

export interface DemoHero {
  role: string;
  id: string;
  url: string;
  source: string;
  title: string;
  language: "fi" | "en";
  type: "article" | "video";
}

export interface DemoManifest {
  schemaVersion: typeof DEMO_MANIFEST_SCHEMA_VERSION;
  selectedAt: string;
  heroes: DemoHero[];
  filler: { count: number; ids: string[] };
  /** Items the demo user has liked in the discovery and interest map scenes (reset --with-likes). */
  mapLikes: string[];
}

export interface FillerCandidate {
  id: string;
  source: string;
  title: string;
  publishedAt: string;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

// Obituaries, violent crime, and similar items are a poor fit for a product demo.
const SENSITIVE_TITLE =
  /kuollut|kuoli|\bdies\b|\bdied\b|killed|murder|shoot|ampu|teloit|execut|surma|raiskau|rape|suicid|itsemurha|terror|mangione|isku\b|räjähd|explosi|viimeisist|last moments|passed away|obituar|muistokirjoit|kuolin|hautaj|funeral|\bICE\b|vankila|poliisi|police/iu;

export function parseDemoManifest(text: string): DemoManifest {
  const manifest = JSON.parse(text) as DemoManifest;
  if (manifest.schemaVersion !== DEMO_MANIFEST_SCHEMA_VERSION) {
    throw new Error("Unsupported demo manifest schema version");
  }
  const ids = [...manifest.heroes.map((hero) => hero.id), ...manifest.filler.ids];
  for (const id of ids) {
    if (!uuidPattern.test(id)) throw new Error(`Invalid demo item id: ${id}`);
  }
  if (new Set(ids).size !== ids.length) throw new Error("Demo manifest repeats an item id");
  for (const hero of manifest.heroes) {
    if (!/^https?:\/\//u.test(hero.url)) throw new Error(`Hero ${hero.id} needs an HTTP(S) URL`);
  }
  if (manifest.mapLikes.length < 5 || manifest.mapLikes.some((id) => !ids.includes(id))) {
    throw new Error("mapLikes needs at least 5 manifest items");
  }
  const roles = new Set(manifest.heroes.map((hero) => hero.role));
  const missing = REQUIRED_HERO_ROLES.filter((role) => !roles.has(role));
  if (missing.length > 0) throw new Error(`Demo manifest lacks roles: ${missing.join(", ")}`);
  if (manifest.filler.ids.length > 0 && manifest.filler.ids.length !== manifest.filler.count) {
    throw new Error("Filler id count does not match the declared count");
  }
  return manifest;
}

/** Newest-first round robin across sources, so every source is represented evenly. */
export function selectFiller(
  candidates: readonly FillerCandidate[],
  excludedIds: ReadonlySet<string>,
  count: number,
): string[] {
  const bySource = new Map<string, FillerCandidate[]>();
  const sorted = [...candidates].sort(
    (left, right) =>
      right.publishedAt.localeCompare(left.publishedAt) || left.id.localeCompare(right.id),
  );
  for (const candidate of sorted) {
    if (excludedIds.has(candidate.id) || SENSITIVE_TITLE.test(candidate.title)) continue;
    const queue = bySource.get(candidate.source) ?? [];
    queue.push(candidate);
    bySource.set(candidate.source, queue);
  }
  const queues = [...bySource.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, queue]) => queue);
  const selected: string[] = [];
  for (let round = 0; selected.length < count; round += 1) {
    let added = false;
    for (const queue of queues) {
      const candidate = queue[round];
      if (candidate && selected.length < count) {
        selected.push(candidate.id);
        added = true;
      }
    }
    if (!added) break;
  }
  return selected;
}
