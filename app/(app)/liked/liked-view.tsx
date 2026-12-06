"use client";

import { CircleAlertIcon } from "lucide-react";
import { useState } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type LikedFeedItem, safeHttpUrl } from "@/lib/feed-ui";
import type { InterestMap } from "@/lib/interest-map";
import { loadInterestMap } from "./interest-map-action";
import LikedList from "./liked-list";

type State =
  | { status: "idle" | "loading" | "error" | "not_enough_likes" }
  | { status: "ok"; map: InterestMap };
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
function labelLines(label: string): string[] {
  const lines: string[] = [];
  for (const word of label.split(/\s+/u)) {
    const last = lines.length - 1;
    if (last >= 0 && (lines[last]?.length ?? 0) + word.length + 1 <= 22) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}
function MapDisplay({ map }: { map: InterestMap }) {
  const likes = map.points.filter((point) => point.kind === "like");
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <svg
            viewBox="0 0 640 640"
            role="img"
            aria-label={`Map of ${likes.length} liked items in ${map.groups.length} ${map.groups.length === 1 ? "group" : "groups"}`}
            className="mx-auto block max-h-160 w-full"
          >
            {map.points.map((point) => {
              const x = point.x * 640;
              const y = point.y * 640;
              if (point.kind === "preference")
                return (
                  <g key={`preference-${point.id}`}>
                    <text
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="fill-foreground"
                      fontSize="24"
                    >
                      ★<title>{point.title}</title>
                    </text>
                    <text
                      x={x + 10}
                      y={y - 8}
                      className="fill-foreground"
                      fontSize="20"
                      paintOrder="stroke"
                      stroke="var(--card)"
                      strokeWidth="4"
                      strokeLinejoin="round"
                    >
                      {point.title}
                    </text>
                  </g>
                );
              const group = map.groups.find((entry) => entry.index === point.group);
              const href = safeHttpUrl(point.url);
              const dot = (
                <circle
                  key={point.id}
                  cx={x}
                  cy={y}
                  r="7"
                  fill={`var(--chart-${group?.color ?? 1})`}
                  stroke={point.language === "fi" ? "var(--card-foreground)" : "none"}
                  strokeWidth="1.5"
                >
                  <title>{point.title}</title>
                </circle>
              );
              return href ? (
                <a
                  key={`like-${point.id}`}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  tabIndex={-1}
                >
                  {dot}
                </a>
              ) : (
                <g key={`like-${point.id}`}>{dot}</g>
              );
            })}
            {map.groups.map((group) => {
              const points = likes.filter((point) => point.group === group.index);
              const x = median(points.map((point) => point.x)) * 640;
              return (
                <text
                  key={group.index}
                  x={x}
                  y={median(points.map((point) => point.y)) * 640}
                  textAnchor={x < 160 ? "start" : x > 480 ? "end" : "middle"}
                  className="fill-card-foreground"
                  fontSize="24"
                  fontWeight="600"
                  pointerEvents="none"
                  paintOrder="stroke"
                  stroke="var(--card)"
                  strokeWidth="5"
                  strokeLinejoin="round"
                >
                  {labelLines(group.label).map((line, index) => (
                    <tspan key={`${index}-${line}`} x={x} dy={index === 0 ? 0 : 26}>
                      {line}
                    </tspan>
                  ))}
                </text>
              );
            })}
          </svg>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Each dot is an item you liked. Items close together are similar in meaning, in Finnish or
        English. Groups are named after one or two close topics. Distances are approximate.
      </p>
      <p className="text-sm text-muted-foreground">
        Outlined dots are Finnish items. Stars are your saved interests.
      </p>
      <div className="flex flex-col gap-3">
        {map.groups.map((group) => (
          <details key={group.index}>
            <summary className="cursor-pointer">
              <span
                aria-hidden="true"
                className="mr-2 inline-block size-3 rounded-full"
                style={{ backgroundColor: `var(--chart-${group.color})` }}
              />
              {group.label} ({group.size})
            </summary>
            <ul className="flex flex-col gap-2 pl-5 pt-2">
              {likes
                .filter((point) => point.group === group.index)
                .map((point) => {
                  const href = safeHttpUrl(point.url);
                  return (
                    <li key={point.id}>
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-4"
                        >
                          {point.title}
                        </a>
                      ) : (
                        point.title
                      )}{" "}
                      <span className="text-sm text-muted-foreground">({point.source})</span>
                    </li>
                  );
                })}
            </ul>
          </details>
        ))}
      </div>
    </div>
  );
}
export default function LikedView({
  items,
  renderedAt,
}: {
  items: LikedFeedItem[];
  renderedAt: string;
}) {
  const [view, setView] = useState("list");
  const [state, setState] = useState<State>({ status: "idle" });
  async function load() {
    setState({ status: "loading" });
    try {
      setState(await loadInterestMap());
    } catch {
      setState({ status: "error" });
    }
  }
  function selectView(value: string[]) {
    const next = value[0];
    if (!next) return;
    setView(next);
    if (next === "map" && state.status === "idle") void load();
  }
  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        aria-label="Liked items view"
        variant="outline"
        value={[view]}
        onValueChange={selectView}
      >
        <ToggleGroupItem value="list">List</ToggleGroupItem>
        <ToggleGroupItem value="map">Map</ToggleGroupItem>
      </ToggleGroup>
      <div hidden={view !== "list"}>
        <LikedList items={items} renderedAt={renderedAt} />
      </div>
      {view !== "map" ? null : state.status === "idle" || state.status === "loading" ? (
        <div aria-busy="true">
          <span className="sr-only" role="status">
            Loading interest map...
          </span>
          <Skeleton className="aspect-square w-full" />
        </div>
      ) : state.status === "error" ? (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>Interest map could not be loaded.</AlertTitle>
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </Alert>
      ) : state.status === "not_enough_likes" ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Like at least 5 items to see your map.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : state.status === "ok" ? (
        <MapDisplay map={state.map} />
      ) : null}
    </div>
  );
}
