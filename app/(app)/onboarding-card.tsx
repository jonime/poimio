"use client";

import { useState } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { nextOnboardingSelection, type OnboardingChoice } from "@/lib/onboarding-selection";
import { dismissOnboarding, saveOnboardingTopics } from "../feed/onboarding-actions";

export function OnboardingCard({ topics }: { topics: readonly OnboardingChoice[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<"save" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending("save");
    setError(null);
    const result = await saveOnboardingTopics(selected);
    if (!result.ok) {
      setError(result.message);
      setPending(null);
    }
  }

  async function dismiss() {
    setPending("dismiss");
    setError(null);
    const result = await dismissOnboarding();
    if (!result.ok) {
      setError(result.message);
      setPending(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>What are you interested in?</CardTitle>
        <CardDescription>
          Pick a few topics to personalize your feed. You can change them later in Tune feed.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ToggleGroup
          multiple
          value={selected}
          onValueChange={(value) => setSelected(nextOnboardingSelection(selected, value))}
          disabled={pending !== null}
          className="flex w-full flex-wrap"
          aria-label="Topics"
        >
          {topics.map((topic) => (
            <ToggleGroupItem key={topic.id} value={topic.id} disabled={pending !== null}>
              {topic.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>{error}</AlertTitle>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="flex gap-2">
        <Button
          type="button"
          disabled={pending !== null || selected.length === 0}
          onClick={() => void save()}
        >
          {pending === "save" ? <Spinner data-icon="inline-start" /> : null}
          Show my feed
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending !== null}
          onClick={() => void dismiss()}
        >
          {pending === "dismiss" ? <Spinner data-icon="inline-start" /> : null}
          Not now
        </Button>
      </CardFooter>
    </Card>
  );
}
