import { encodeCsv, parseCsv } from "./early-ranking.ts";
import {
  assessOnboardingReview,
  ONBOARDING_REVIEW_LIMIT,
  type OnboardingReviewStatus,
} from "./onboarding-topics.ts";
import { requireDefined } from "./required.ts";

export const ONBOARDING_BASELINE_ID = "baseline";
const reviewColumns = ["topic_id", "position", "title", "on_topic"] as const;

export interface OnboardingReviewRow {
  topicId: string;
  position: number;
  title: string;
  onTopic: boolean | null;
}

export interface OnboardingTopicReview {
  id: string;
  row_count: number;
  on_topic: number | null;
  status: OnboardingReviewStatus;
}

export interface OnboardingReviewSummary {
  embedding_model: string;
  baseline: { row_count: number; on_topic: number | null };
  topics: OnboardingTopicReview[];
}

export function reviewRows(topicId: string, titles: readonly string[]): OnboardingReviewRow[] {
  return titles.slice(0, ONBOARDING_REVIEW_LIMIT).map((title, index) => ({
    topicId,
    position: index + 1,
    title,
    onTopic: null,
  }));
}

export function encodeReviewCsv(rows: readonly OnboardingReviewRow[]): string {
  return encodeCsv([
    [...reviewColumns],
    ...rows.map((row) => [
      row.topicId,
      String(row.position),
      row.title,
      row.onTopic === null ? "" : row.onTopic ? "1" : "0",
    ]),
  ]);
}

function parseMark(value: string, label: string): boolean | null {
  if (value === "") return null;
  if (value === "1") return true;
  if (value === "0") return false;
  throw new Error(`${label} on_topic must be 1, 0, or empty`);
}

export function parseReviewCsv(csv: string): OnboardingReviewRow[] {
  const [header, ...rows] = parseCsv(csv);
  if (!header || reviewColumns.some((column, index) => header[index] !== column)) {
    throw new Error("onboarding review CSV has an unexpected header");
  }
  return rows
    .filter((row) => row.some((cell) => cell.trim().length > 0))
    .map((row, index) => {
      const topicId = requireDefined(row[0], `review row ${index + 1} topic_id`);
      const position = Number(row[1]);
      const title = requireDefined(row[2], `review row ${index + 1} title`);
      if (!Number.isInteger(position) || position < 1 || position > ONBOARDING_REVIEW_LIMIT) {
        throw new Error(`review row ${index + 1} has an invalid position`);
      }
      return {
        topicId,
        position,
        title,
        onTopic: parseMark(row[3] ?? "", `review row ${index + 1}`),
      };
    });
}

export function mergeReviewMarks(
  next: readonly OnboardingReviewRow[],
  previous: readonly OnboardingReviewRow[],
): OnboardingReviewRow[] {
  const marks = new Map(
    previous.map((row) => [`${row.topicId}\u0000${row.position}\u0000${row.title}`, row.onTopic]),
  );
  return next.map((row) => ({
    ...row,
    onTopic: marks.get(`${row.topicId}\u0000${row.position}\u0000${row.title}`) ?? null,
  }));
}

export function summarizeOnboardingReview(input: {
  embeddingModel: string;
  topicIds: readonly string[];
  rows: readonly OnboardingReviewRow[];
}): OnboardingReviewSummary {
  const marksFor = (topicId: string) =>
    input.rows
      .filter((row) => row.topicId === topicId)
      .sort((left, right) => left.position - right.position);
  const baselineRows = marksFor(ONBOARDING_BASELINE_ID);
  const baseline = assessOnboardingReview(
    baselineRows.length,
    baselineRows.map((row) => row.onTopic),
  );
  return {
    embedding_model: input.embeddingModel,
    baseline: { row_count: baselineRows.length, on_topic: baseline.on_topic },
    topics: input.topicIds.map((id) => {
      const topicRows = marksFor(id);
      const assessment = assessOnboardingReview(
        topicRows.length,
        topicRows.map((row) => row.onTopic),
      );
      return {
        id,
        row_count: topicRows.length,
        on_topic: assessment.on_topic,
        status: assessment.status,
      };
    }),
  };
}
