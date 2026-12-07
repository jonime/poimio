export function trialDeletionDate(createdAt: string): string {
  return new Date(Date.parse(createdAt) + 30 * 24 * 60 * 60 * 1000).toISOString();
}

export function formatTrialDeletionDate(createdAt: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(trialDeletionDate(createdAt)),
  );
}
