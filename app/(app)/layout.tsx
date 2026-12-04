import { type ReactNode, Suspense } from "react";
import { AppHeader, AppHeaderFallback } from "@/components/app-header";
import { displayNameFromClaims } from "@/lib/app-access";
import { isSourceDiscoveryAdmin } from "@/lib/source-discovery-access";
import { createClient } from "@/lib/supabase/server";
import { GuestHeader, HeaderFallback } from "./guest-header";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense
        fallback={
          <HeaderFallback>
            <AppHeaderFallback />
          </HeaderFallback>
        }
      >
        <SessionHeader />
      </Suspense>
      {children}
    </>
  );
}

async function SessionHeader() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || typeof claims?.sub !== "string" || !claims.sub) {
    return (
      <GuestHeader>
        <AppHeader guest />
      </GuestHeader>
    );
  }

  const isAdmin = await isSourceDiscoveryAdmin(supabase);
  return <AppHeader displayName={displayNameFromClaims(claims) ?? null} isAdmin={isAdmin} />;
}
