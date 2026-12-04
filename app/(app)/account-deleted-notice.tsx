"use client";

import { CheckCircle2Icon } from "lucide-react";
import { useEffect } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";

export function AccountDeletedNotice({ show }: { show: boolean }) {
  useEffect(() => {
    if (!show) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("account");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [show]);

  if (!show) return null;
  return (
    <Alert>
      <CheckCircle2Icon aria-hidden="true" />
      <AlertTitle>Your account and personal feed data were deleted from the service.</AlertTitle>
    </Alert>
  );
}
