import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import type { FeedItem } from "./feed-ui";
import { requireDefined } from "./required";
import type { createClient } from "./supabase/server";

export async function logFeedServed(
  supabase: Awaited<ReturnType<typeof createClient>>,
  items: FeedItem[],
  previousCards: number,
) {
  if (items.length === 0) return;

  try {
    const pageId = crypto.randomUUID();
    const servedAt = new Date().toISOString();
    const positions = new Map<string, number>();
    let position = previousCards;
    const rows = items.map((item) => {
      const representativeId = item.duplicate_of ?? item.id;
      if (!item.duplicate_of) positions.set(item.id, ++position);
      return {
        page_id: pageId,
        item_id: item.id,
        card_position: positions.get(representativeId),
        representative_id: representativeId,
        reason: item.reason,
        served_at: servedAt,
      };
    });
    const { data, error } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (error || !token) return;

    after(async () => {
      try {
        const client = createSupabaseClient(
          requireDefined(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL"),
          requireDefined(
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
            "NEXT_PUBLIC_SUPABASE_ANON_KEY",
          ),
          {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          },
        );
        await client.from("feed_served").upsert(rows, {
          onConflict: "user_id,page_id,item_id",
          ignoreDuplicates: true,
        });
      } catch {}
    });
  } catch {}
}
