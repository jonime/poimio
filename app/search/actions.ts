"use server";

import { type SearchState, type SearchUserClient, searchItemsForUser } from "../../lib/search.ts";
import { createClient } from "../../lib/supabase/server.ts";

export async function searchItems(
  _prevState: SearchState,
  formData: FormData,
): Promise<SearchState> {
  const client = (await createClient()) as unknown as SearchUserClient;
  return searchItemsForUser({
    query: formData.get("query"),
    userClient: client,
    apiKey: process.env.OPENAI_API_KEY ?? "",
  });
}
