"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { createClient } from "@/lib/supabase/client";

export function ConnectGoogleButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connectGoogle() {
    setPending(true);
    setError(null);
    try {
      const { error } = await createClient().auth.linkIdentity({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (!error) return;
      if (error.code === "identity_already_exists") {
        setError(
          "This Google account is already connected to another Poimio account. Sign out and sign in with Google; trial data will not be merged.",
        );
        setPending(false);
        return;
      }
    } catch {}
    setError("Google connection is unavailable. Please try again.");
    setPending(false);
  }
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" onClick={connectGoogle} disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        {pending ? "Connecting to Google..." : "Connect Google to keep your data"}
      </Button>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
