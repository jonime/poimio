"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { SourceRow } from "./source-row";

type Source = {
  id: string;
  name: string;
  language: string;
  kind: string;
  description: string | null;
};

export function SourceGroups({
  sources,
  hiddenIds,
  isAdmin = false,
  inactive = false,
}: {
  sources: Source[];
  hiddenIds: string[];
  isAdmin?: boolean;
  inactive?: boolean;
}) {
  const [order, setOrder] = useState(() => sources.map((source) => source.id));
  const known = new Set(order);
  const added = sources.filter((source) => !known.has(source.id));
  if (added.length) setOrder([...order, ...added.map((source) => source.id)]);
  const positions = new Map(
    [...order, ...added.map((source) => source.id)].map((id, index) => [id, index]),
  );
  const hidden = new Set(hiddenIds);
  const orderedSources = sources.toSorted(
    (a, b) => (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0),
  );

  return (
    <>
      {(inactive
        ? ([
            ["rss", "Deactivated feeds"],
            ["youtube", "Deactivated videos"],
          ] as const)
        : ([
            ["rss", "Feeds"],
            ["youtube", "Videos"],
          ] as const)
      ).map(([kind, title]) => {
        const group = orderedSources.filter((source) => source.kind === kind);
        if (group.length === 0) return null;
        return (
          <section key={kind} aria-labelledby={`sources-${kind}`} className="flex flex-col gap-3">
            <h2 id={`sources-${kind}`} className="text-lg font-semibold">
              {title}
            </h2>
            <Card>
              <CardContent>
                <FieldGroup>
                  {group.map((source) => (
                    <SourceRow
                      key={source.id}
                      source={source}
                      visible={!hidden.has(source.id)}
                      isAdmin={isAdmin}
                      inactive={inactive}
                    />
                  ))}
                </FieldGroup>
              </CardContent>
            </Card>
          </section>
        );
      })}
    </>
  );
}
