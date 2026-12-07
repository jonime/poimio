import type { SupabaseClient } from "@supabase/supabase-js";

const trialDurationMs = 30 * 24 * 60 * 60 * 1000;

export async function cleanupExpiredTrials(client: SupabaseClient): Promise<void> {
  const { data, error } = await client.rpc("expired_anonymous_user_ids");
  if (error) throw new Error("Could not find expired trial accounts");

  for (const { id } of data as { id: string }[]) {
    const result = await client.auth.admin.getUserById(id);
    if (result.error) {
      if (result.error.status === 404) continue;
      throw new Error("Could not check an expired trial account");
    }
    const user = result.data.user;
    if (!user?.is_anonymous || !(Date.parse(user.created_at) < Date.now() - trialDurationMs))
      continue;

    const deleted = await client.auth.admin.deleteUser(id);
    if (deleted.error && deleted.error.status !== 404) {
      throw new Error("Could not delete an expired trial account");
    }
  }
}
