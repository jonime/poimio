import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { readRemainingSearches, type SearchUserClient } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";
import { SearchForm } from "./search-form";

export const instant = true;

export default function SearchPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6">
      <h1 id="search-heading" className="text-2xl font-semibold tracking-tight">
        Search
      </h1>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true">
            <p role="status" className="sr-only">
              Loading search...
            </p>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-4 w-48" />
          </div>
        }
      >
        <SearchContent />
      </Suspense>
    </main>
  );
}

async function SearchContent() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (error || typeof userId !== "string" || userId.length === 0) redirect("/login");

  const remaining = await readRemainingSearches(supabase as unknown as SearchUserClient, userId);
  return <SearchForm initialRemaining={remaining} />;
}
