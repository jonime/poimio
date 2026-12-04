"use server";

import type { SimilarItem } from "@/lib/similar-items";
import { createClient } from "@/lib/supabase/server";

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function loadSimilarItems(
  itemId: string,
  excludeIds: string[],
): Promise<SimilarItem[]> {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError || typeof claimsData?.claims?.sub !== "string") {
    throw new Error("Authentication required.");
  }
  if (
    typeof itemId !== "string" ||
    !uuidPattern.test(itemId) ||
    !Array.isArray(excludeIds) ||
    excludeIds.length > 20 ||
    excludeIds.some((id) => typeof id !== "string" || !uuidPattern.test(id))
  ) {
    throw new Error("Invalid item IDs.");
  }
  try {
    const { data, error } = await supabase.rpc("get_similar_items", {
      p_item_id: itemId,
      p_limit: 5,
      p_exclude_ids: excludeIds,
    });
    if (error) throw error;
    return (data ?? []) as SimilarItem[];
  } catch {
    throw new Error("Could not load similar items.");
  }
}
