"use client";

import { CircleAlertIcon, Trash2Icon } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { type DeleteAccountResult, deleteAccount } from "./actions";

const errorMessages: Record<DeleteAccountResult["error"], string> = {
  confirmation_required: "Enter DELETE exactly to continue.",
  not_signed_in: "Your session has ended. Reload the page and sign in again.",
  delete_failed: "Your account could not be deleted. It is unchanged; please try again.",
  delete_unconfirmed:
    "We could not confirm the deletion. Reload the page or contact us before trying again.",
};

export function DeleteAccountDialog() {
  const [confirmation, setConfirmation] = useState("");
  const [result, setResult] = useState<DeleteAccountResult | null>(null);
  const [pending, startTransition] = useTransition();

  function reset(open: boolean) {
    if (!open) {
      setConfirmation("");
      setResult(null);
    }
  }

  function submit() {
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await deleteAccount(confirmation));
      } catch {
        setResult({ ok: false, error: "delete_unconfirmed" });
      }
    });
  }

  return (
    <AlertDialog onOpenChange={reset}>
      <AlertDialogTrigger
        render={
          <Button variant="destructive">
            <Trash2Icon data-icon="inline-start" aria-hidden="true" />
            Delete my account
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia className="bg-destructive/10 text-destructive">
            <Trash2Icon aria-hidden="true" />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete your account?</AlertDialogTitle>
          <AlertDialogDescription>
            This immediately deletes your account and personal feed data. It cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FieldGroup>
          <Field data-invalid={result?.error === "confirmation_required" || undefined}>
            <FieldLabel htmlFor="delete-account-confirmation">Type DELETE to confirm</FieldLabel>
            <Input
              id="delete-account-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.currentTarget.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
              aria-invalid={result?.error === "confirmation_required" || undefined}
            />
            <FieldDescription>
              This deletes feedback, preferences, hidden sources, item opens, and usage logs.
            </FieldDescription>
          </Field>
        </FieldGroup>
        {result && (
          <Alert variant="destructive">
            <CircleAlertIcon aria-hidden="true" />
            <AlertDescription>{errorMessages[result.error]}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending || confirmation !== "DELETE"}
            onClick={submit}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden="true" />}
            {pending ? "Deleting..." : "Delete my account"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
