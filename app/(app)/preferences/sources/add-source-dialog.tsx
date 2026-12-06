"use client";

import { ManualSourceForm } from "@/app/(app)/admin/sources/manual-source-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function AddSourceDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button />}>Add source</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add source</DialogTitle>
          <DialogDescription>
            Find a feed and approve it for the shared source list.
          </DialogDescription>
        </DialogHeader>
        <ManualSourceForm />
      </DialogContent>
    </Dialog>
  );
}
