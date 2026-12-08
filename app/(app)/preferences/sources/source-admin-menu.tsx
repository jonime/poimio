"use client";

import { MoreHorizontalIcon } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/toast";
import { generateDescription, removeSource, setSourceActive } from "./admin-actions";

export function SourceAdminMenu({
  id,
  name,
  inactive = false,
}: {
  id: string;
  name: string;
  inactive?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  async function generate() {
    setPending(true);
    try {
      const result = await generateDescription(id);
      if (result.ok) toast.add({ title: `Description generated for ${name}.`, type: "success" });
      else
        toast.add({
          title: "Could not generate description",
          description:
            result.error === "no_titles"
              ? "No item titles are available. Ingest the source and try again."
              : result.error === "changed"
                ? "The source changed while generating. Please try again."
                : "Please try again later.",
          type: "error",
        });
    } catch {
      toast.add({
        title: "Could not generate description",
        description: "Please try again later.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }
  async function changeActive() {
    setPending(true);
    try {
      const result = await setSourceActive(id, inactive);
      if (result.ok)
        toast.add({ title: `${name} ${inactive ? "restored" : "deactivated"}.`, type: "success" });
      else
        toast.add({
          title: "Could not update source",
          description: "Please try again.",
          type: "error",
        });
    } catch {
      toast.add({
        title: "Could not update source",
        description: "Please try again.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }
  async function remove() {
    setPending(true);
    try {
      const result = await removeSource(id);
      if (result.ok) {
        setConfirmRemoval(false);
        toast.add({ title: `${name} removed.`, type: "success" });
      } else
        toast.add({
          title: "Could not remove source",
          description: "Please try again.",
          type: "error",
        });
    } catch {
      toast.add({
        title: "Could not remove source",
        description: "Please try again.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mt-1"
              aria-label={`Actions for ${name}`}
              disabled={pending}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            {!inactive && (
              <DropdownMenuItem onClick={generate}>Generate description</DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={changeActive}>
              {inactive ? "Restore" : "Deactivate"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setConfirmRemoval(true)}>
              Remove permanently
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirmRemoval} onOpenChange={setConfirmRemoval}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {name} permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the source and its ingested items, likes, feedback, clicks, and related
              usage records for all users. This cannot be undone. The source can be added again
              later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={remove}>
              {pending ? "Removing…" : "Remove permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
