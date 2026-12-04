"use client";

import { EllipsisVerticalIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadSimilarItems } from "@/app/feed/similar-actions";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime, safeHttpUrl } from "@/lib/feed-ui";
import type { SimilarItem } from "@/lib/similar-items";

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "loaded"; items: SimilarItem[] };

export function useSimilarItems(itemId: string, excludeIds: string[]) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ status: "loading" });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const request = useRef(0);

  function load() {
    const current = ++request.current;
    setState({ status: "loading" });
    void loadSimilarItems(itemId, excludeIds).then(
      (items) => {
        if (request.current === current) setState({ status: "loaded", items });
      },
      () => {
        if (request.current === current) setState({ status: "error" });
      },
    );
  }

  function toggle() {
    if (open) {
      request.current++;
      setOpen(false);
    } else {
      setOpen(true);
      load();
    }
  }

  function close() {
    request.current++;
    setOpen(false);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open]);
  return { open, state, headingRef, triggerRef, toggle, close, retry: load };
}

export function SimilarMenu({
  title,
  similar,
}: {
  title: string;
  similar: ReturnType<typeof useSimilarItems>;
}) {
  const suppressFinalFocus = useRef(false);
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) suppressFinalFocus.current = false;
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            ref={similar.triggerRef}
            className="ml-auto"
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label={`More actions for ${title}`}
          />
        }
      >
        <EllipsisVerticalIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-max min-w-48 max-w-[min(20rem,calc(100vw-2rem))]"
        align="end"
        finalFocus={() => !suppressFinalFocus.current}
      >
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              suppressFinalFocus.current = !similar.open;
              similar.toggle();
            }}
          >
            More like this
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SimilarItemsList({
  title,
  language,
  renderedAt,
  similar,
}: {
  title: string;
  language: "fi" | "en";
  renderedAt: string;
  similar: ReturnType<typeof useSimilarItems>;
}) {
  if (!similar.open) return null;
  const items =
    similar.state.status === "loaded"
      ? similar.state.items.slice(0, 5).filter((item) => safeHttpUrl(item.url))
      : [];
  return (
    <section
      aria-label={`More like ${title}`}
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 ref={similar.headingRef} tabIndex={-1} className="font-medium">
          More like this
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={similar.close}>
          Close
        </Button>
      </div>
      {similar.state.status === "loading" && (
        <div role="status" aria-label="Loading similar items" className="flex flex-col gap-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
      {similar.state.status === "error" && (
        <Alert variant="destructive">
          <AlertTitle>Could not load similar items.</AlertTitle>
          <Button type="button" variant="outline" size="sm" onClick={similar.retry}>
            Try again
          </Button>
        </Alert>
      )}
      {similar.state.status === "loaded" &&
        (items.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No similar items right now.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.id} className="flex flex-col gap-1">
                <a
                  className="break-words underline underline-offset-4"
                  href={safeHttpUrl(item.url) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.title}
                </a>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>{item.source_name}</span>
                  <time dateTime={item.published_at}>
                    {formatRelativeTime(item.published_at, new Date(renderedAt))}
                  </time>
                  {item.type === "video" && <Badge variant="outline">Video</Badge>}
                  {item.language !== language && (
                    <Badge variant="secondary">
                      {item.language === "fi" ? "Suomeksi" : "In English"}
                    </Badge>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
