import { UMAP } from "umap-js";
import { requireDefined } from "./required.ts";

export interface InterestMapLike {
  id: string;
  title: string;
  url: string;
  source: string;
  language: "fi" | "en";
  vector: number[];
}
export interface InterestMapPreference {
  id: string;
  label: string;
  vector: number[];
}
export interface InterestMapTopic {
  id: string;
  label: string;
  vector: number[];
}
export interface InterestMapPoint {
  id: string;
  x: number;
  y: number;
  kind: "like" | "preference";
  group: number | null;
  title: string;
  url: string | null;
  source: string | null;
  language: "fi" | "en" | null;
}
export interface InterestMapGroup {
  index: number;
  label: string;
  label_source: "topic" | "title";
  size: number;
  color: number;
}
export interface InterestMap {
  points: InterestMapPoint[];
  groups: InterestMapGroup[];
}
export interface InterestMapInput {
  likes: InterestMapLike[];
  preferences: InterestMapPreference[];
  topics: InterestMapTopic[];
  threshold: number;
}
const seed = 6112026;
function randomGenerator(): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function at<T>(values: readonly T[], index: number): T {
  return requireDefined(values[index], `array element ${index}`);
}
export function cosineSimilarity(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += at(a, i) * at(b, i);
  return Math.max(-1, Math.min(1, sum));
}
export function normalizedMean(vectors: number[][]): number[] {
  const sums = Array<number>(at(vectors, 0).length).fill(0);
  for (const vector of vectors)
    for (let i = 0; i < sums.length; i++) sums[i] = at(sums, i) + at(vector, i);
  const norm = Math.sqrt(sums.reduce((sum, value) => sum + value * value, 0));
  return norm === 0 ? sums : sums.map((value) => value / norm);
}
type Clustering = { assignments: number[]; centers: number[][] };
function cluster(vectors: number[][], k: number): Clustering {
  const random = randomGenerator();
  const chosen = new Set<number>([Math.floor(random() * vectors.length)]);
  while (chosen.size < k) {
    const weights = vectors.map((vector, i) =>
      chosen.has(i)
        ? 0
        : Math.min(
            ...[...chosen].map((index) => (1 - cosineSimilarity(vector, at(vectors, index))) ** 2),
          ),
    );
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let target = random() * total;
    let selected = -1;
    if (total > 0)
      for (let i = 0; i < weights.length; i++) {
        target -= at(weights, i);
        if (target < 0 && !chosen.has(i)) {
          selected = i;
          break;
        }
      }
    if (selected < 0) selected = vectors.findIndex((_, i) => !chosen.has(i));
    chosen.add(selected);
  }
  const centers = [...chosen].map((index) => at(vectors, index));
  let assignments: number[] = [];
  for (let iteration = 0; iteration < 50; iteration++) {
    const next = vectors.map((vector) => {
      let best = 0;
      for (let j = 1; j < k; j++)
        if (cosineSimilarity(vector, at(centers, j)) > cosineSimilarity(vector, at(centers, best)))
          best = j;
      return best;
    });
    if (next.every((group, i) => group === assignments[i])) break;
    assignments = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => assignments[i] === j);
      if (members.length > 0) centers[j] = normalizedMean(members);
    }
  }
  return { assignments, centers };
}
function silhouette(
  vectors: number[][],
  assignments: number[],
  k: number,
  distances: number[][],
): number {
  const sizes = Array<number>(k).fill(0);
  for (const group of assignments) sizes[group] = at(sizes, group) + 1;
  if (sizes.some((size) => size === 0)) return -1;
  let total = 0;
  for (let i = 0; i < vectors.length; i++) {
    const own = at(assignments, i);
    if (at(sizes, own) === 1) continue;
    const sums = Array<number>(k).fill(0);
    for (let j = 0; j < vectors.length; j++)
      if (i !== j) {
        const group = at(assignments, j);
        sums[group] = at(sums, group) + at(at(distances, i), j);
      }
    const a = at(sums, own) / (at(sizes, own) - 1);
    let b = Infinity;
    for (let j = 0; j < k; j++) if (j !== own) b = Math.min(b, at(sums, j) / at(sizes, j));
    if (Math.max(a, b) > 0) total += (b - a) / Math.max(a, b);
  }
  return total / vectors.length;
}
export function buildInterestMap(input: InterestMapInput): InterestMap {
  const likes = [...input.likes].sort((a, b) => a.id.localeCompare(b.id));
  if (likes.length < 5) return { points: [], groups: [] };
  const preferences = [...input.preferences].sort((a, b) => a.id.localeCompare(b.id));
  const topics = [...input.topics].sort((a, b) => a.id.localeCompare(b.id));
  const vectors = likes.map((like) => like.vector);
  const distances = vectors.map((a) => vectors.map((b) => 1 - cosineSimilarity(a, b)));
  let best: Clustering = { assignments: likes.map(() => 0), centers: [normalizedMean(vectors)] };
  let bestScore = 0.1;
  for (let k = 2; k <= Math.min(5, likes.length - 1); k++) {
    const candidate = cluster(vectors, k);
    const score = silhouette(vectors, candidate.assignments, k, distances);
    if (score >= 0.1 && (best.centers.length === 1 || score > bestScore)) {
      best = candidate;
      bestScore = score;
    }
  }
  const groups = best.centers.map((center, index): InterestMapGroup => {
    const members = likes.filter((_, i) => best.assignments[i] === index);
    const typical = members.reduce((a, b) =>
      cosineSimilarity(b.vector, center) > cosineSimilarity(a.vector, center) ? b : a,
    );
    const matches = topics
      .map((topic) => ({ topic, similarity: cosineSimilarity(center, topic.vector) }))
      .sort((a, b) => b.similarity - a.similarity || a.topic.id.localeCompare(b.topic.id));
    const first = matches[0];
    const topic =
      first && first.similarity >= input.threshold
        ? matches
            .filter(
              (match) =>
                match.similarity >= input.threshold && match.similarity >= first.similarity - 0.1,
            )
            .slice(0, 2)
            .map((match) => match.topic.label)
            .join(" · ")
        : undefined;
    return {
      index,
      label: topic ?? typical.title.slice(0, 40),
      label_source: topic === undefined ? "title" : "topic",
      size: members.length,
      color: index + 1,
    };
  });
  const allVectors = [...vectors, ...preferences.map((preference) => preference.vector)];
  const layout = new UMAP({
    nComponents: 2,
    nNeighbors: Math.min(15, allVectors.length - 1),
    minDist: 0.1,
    distanceFn: (a, b) => 1 - cosineSimilarity(a, b),
    random: randomGenerator(),
  }).fit(allVectors);
  const scale = (dimension: number, value: number) => {
    const values = layout.map((point) => at(point, dimension));
    const min = Math.min(...values);
    const max = Math.max(...values);
    return max === min ? 0.5 : 0.05 + (0.9 * (value - min)) / (max - min);
  };
  const entries = [
    ...likes.map((like, i) => ({
      id: like.id,
      kind: "like" as const,
      group: at(best.assignments, i),
      title: like.title,
      url: like.url,
      source: like.source,
      language: like.language,
    })),
    ...preferences.map((preference) => ({
      id: preference.id,
      kind: "preference" as const,
      group: null,
      title: preference.label,
      url: null,
      source: null,
      language: null,
    })),
  ];
  const points = entries.map((point, i) => ({
    ...point,
    x: scale(0, at(at(layout, i), 0)),
    y: scale(1, at(at(layout, i), 1)),
  }));
  return { points, groups };
}
