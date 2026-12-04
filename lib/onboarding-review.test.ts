import { describe, expect, it } from "vitest";
import { EMBEDDING_MODEL_VERSION } from "./embeddings.ts";
import {
  encodeReviewCsv,
  mergeReviewMarks,
  ONBOARDING_BASELINE_ID,
  parseReviewCsv,
  summarizeOnboardingReview,
} from "./onboarding-review.ts";

describe("onboarding review file", () => {
  it("keeps marks only when the topic, position, and title still match", () => {
    const next = [
      { topicId: ONBOARDING_BASELINE_ID, position: 1, title: "Baseline", onTopic: null },
      { topicId: "ai-software", position: 1, title: "Model release", onTopic: null },
      { topicId: "ai-software", position: 2, title: "Changed title", onTopic: null },
    ];
    const merged = mergeReviewMarks(next, [
      { topicId: ONBOARDING_BASELINE_ID, position: 1, title: "Baseline", onTopic: false },
      { topicId: "ai-software", position: 1, title: "Model release", onTopic: true },
      { topicId: "ai-software", position: 2, title: "Old title", onTopic: true },
    ]);
    expect(merged.map((row) => row.onTopic)).toEqual([false, true, null]);
    expect(parseReviewCsv(encodeReviewCsv(merged))).toEqual(merged);
  });

  it("records row counts and approval without titles", () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      topicId: "ai-software",
      position: index + 1,
      title: `Title ${index + 1}`,
      onTopic: index < 8,
    }));
    const summary = summarizeOnboardingReview({
      embeddingModel: EMBEDDING_MODEL_VERSION,
      topicIds: ["ai-software", "cars-engineering"],
      rows: [
        ...rows,
        { topicId: ONBOARDING_BASELINE_ID, position: 1, title: "Baseline", onTopic: true },
      ],
    });
    expect(summary).toEqual({
      embedding_model: EMBEDDING_MODEL_VERSION,
      baseline: { row_count: 1, on_topic: null },
      topics: [
        { id: "ai-software", row_count: 10, on_topic: 8, status: "approved" },
        { id: "cars-engineering", row_count: 0, on_topic: null, status: "not_evaluable" },
      ],
    });
    expect(JSON.stringify(summary)).not.toContain("Title");
  });
});
