export const MAX_ONBOARDING_PICKS = 5;

export interface OnboardingChoice {
  id: string;
  label: string;
}

export function nextOnboardingSelection(
  current: readonly string[],
  next: readonly string[],
): string[] {
  if (next.length > MAX_ONBOARDING_PICKS) return [...current];
  return [...next];
}
