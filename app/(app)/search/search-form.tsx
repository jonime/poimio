"use client";

import { useActionState, useState } from "react";
import { searchItems } from "@/app/search/actions";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { formatRelativeTime, safeHttpUrl } from "@/lib/feed-ui";
import { MAX_SEARCH_QUERY_CHARS, SEARCH_EMPTY_MESSAGE, type SearchState } from "@/lib/search";

function liveStatusText(state: SearchState): string {
  if (state.status === "idle") return "";
  if (state.status === "ok") {
    if (state.items.length === 0) return SEARCH_EMPTY_MESSAGE;
    return `Found ${state.items.length} ${state.items.length === 1 ? "result" : "results"}.`;
  }
  return state.message ?? "";
}

export function SearchForm({
  initialRemaining,
  action = searchItems,
}: {
  initialRemaining: number | null;
  action?: (prevState: SearchState, formData: FormData) => Promise<SearchState>;
}) {
  const [query, setQuery] = useState("");
  const [state, formAction, isPending] = useActionState(action, {
    status: "idle",
    items: [],
    remaining: initialRemaining,
    renderedAt: null,
    message: null,
  });

  const remaining = state.remaining;
  const remainingLabel =
    remaining === null
      ? "Searches left in the last 24 hours: unavailable"
      : `${remaining} ${remaining === 1 ? "search" : "searches"} left in the last 24 hours`;
  const invalidInput = state.status === "invalid_input";
  const results = state.items.filter((item) => safeHttpUrl(item.url) !== null);
  const renderedAt = state.renderedAt ? new Date(state.renderedAt) : new Date();

  return (
    <div className="flex flex-col gap-6">
      <form action={formAction} className="flex flex-col gap-4">
        <FieldGroup>
          <Field data-invalid={invalidInput ? true : undefined}>
            <FieldLabel htmlFor="search-query">Search</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                id="search-query"
                name="query"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                maxLength={MAX_SEARCH_QUERY_CHARS}
                placeholder="e.g. sähköautot or Mars missions"
                aria-invalid={invalidInput ? true : undefined}
              />
              <Button type="submit" disabled={isPending} className="shrink-0">
                {isPending && <Spinner data-icon="inline-start" />}
                Search
              </Button>
            </div>
            <FieldDescription>{remainingLabel}</FieldDescription>
            {invalidInput && state.message && <FieldError>{state.message}</FieldError>}
          </Field>
        </FieldGroup>

        <p role="status" aria-live="polite" className="sr-only">
          {liveStatusText(state)}
        </p>

        {state.status === "limit_reached" && state.message && (
          <Alert>
            <AlertTitle>{state.message}</AlertTitle>
          </Alert>
        )}

        {state.status === "unavailable" && state.message && (
          <Alert variant="destructive">
            <AlertTitle>{state.message}</AlertTitle>
            <Button type="submit" variant="outline" size="sm" disabled={isPending}>
              Try again
            </Button>
          </Alert>
        )}
      </form>

      {state.status === "ok" &&
        (results.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{SEARCH_EMPTY_MESSAGE}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {results.map((item) => {
              const href = safeHttpUrl(item.url);
              if (!href) return null;
              return (
                <li key={item.id} className="flex flex-col gap-1">
                  <a
                    className="break-words underline underline-offset-4"
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.title}
                  </a>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span>{item.source_name}</span>
                    <time dateTime={item.published_at}>
                      {formatRelativeTime(item.published_at, renderedAt)}
                    </time>
                    {item.type === "video" && <Badge variant="outline">Video</Badge>}
                    <Badge variant="secondary">
                      {item.language === "fi" ? "Suomeksi" : "In English"}
                    </Badge>
                    {item.feedback_kind === "like" && <Badge variant="secondary">Liked</Badge>}
                    {item.feedback_kind === "seen" && <Badge variant="secondary">Seen</Badge>}
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}
