export function isLocalSupabaseProjectUrl(value: string): boolean {
  return value === "http://localhost:54321" || value === "http://127.0.0.1:54321";
}
