"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { signInAnonymously } from "../auth/actions";

export function TrialSignInForm() {
  const [error, formAction, pending] = useActionState(signInAnonymously, null);

  return (
    <form action={formAction} className="flex flex-col gap-2" aria-busy={pending}>
      <Button type="submit" variant="outline" size="lg" disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        {pending ? "Starting trial..." : "Try it"}
      </Button>
      <p className="text-sm text-muted-foreground">
        No account needed. Your trial is private to this browser and deleted after 30 days.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
