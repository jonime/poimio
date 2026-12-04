import "server-only";
import catalog from "./onboarding-topics.json";
import { parseOnboardingCatalog } from "./onboarding-topics.ts";

const parsed = parseOnboardingCatalog(catalog);

/** Labels only. Descriptions and embeddings stay in this server module. */
export function onboardingTopicChoices(): Array<{ id: string; label: string }> {
  return parsed.topics.map((topic) => ({ id: topic.id, label: topic.label }));
}

export function onboardingCatalog() {
  return parsed;
}
