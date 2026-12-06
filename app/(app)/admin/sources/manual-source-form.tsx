"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ManualSource } from "@/lib/manual-source-discovery";
import { decideCandidate, previewManualSource, submitManualSource } from "./actions";

export function ManualSourceForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [source, setSource] = useState<ManualSource | null>(null);
  const [name, setName] = useState("");
  const [language, setLanguage] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function preview() {
    setError(null);
    setMessage(null);
    setSource(null);
    startTransition(async () => {
      try {
        const result = await previewManualSource(url);
        if (!result.ok) {
          setError(
            result.error === "already_known"
              ? "This feed is already known."
              : "Could not find a readable feed. Try a direct feed URL.",
          );
          return;
        }
        setSource(result.source);
        setName(result.source.name);
        setLanguage(result.source.language ? [result.source.language] : []);
      } catch {
        setError("Could not find a readable feed. Please try again.");
      }
    });
  }
  function submit() {
    if (!source) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await submitManualSource(url, name, language[0], source.feedUrl);
        if (!result.ok) {
          setError(
            result.error === "already_known"
              ? "This feed is already known."
              : "Could not save this source. Please check the details and try again.",
          );
          return;
        }
        setSource(null);
        setCandidateId(result.candidateId);
        setMessage("Source ready for approval.");
        router.refresh();
      } catch {
        setError("Could not save this source. Please try again.");
      }
    });
  }
  function approve() {
    if (!candidateId) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await decideCandidate(candidateId, "approve");
        if (!result.ok || (result.status !== "approved" && result.status !== "unchanged")) {
          setError("Could not approve this source. Review it in Source discovery.");
          return;
        }
        setCandidateId(null);
        setUrl("");
        setMessage("Source added. New items will appear after ingestion.");
        router.refresh();
      } catch {
        setError("Could not approve this source. Review it in Source discovery.");
      }
    });
  }
  return (
    <FieldGroup>
      {!candidateId && (
        <Field>
          <FieldLabel htmlFor="source-url">Website, feed or YouTube channel URL</FieldLabel>
          <Input
            id="source-url"
            type="url"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setSource(null);
            }}
            disabled={pending}
          />
        </Field>
      )}
      {!candidateId && (
        <Button type="button" onClick={preview} disabled={pending || !url.trim()}>
          {pending ? "Working…" : "Find feed"}
        </Button>
      )}
      {candidateId && (
        <>
          <p className="text-sm text-muted-foreground">
            Closing this dialog keeps the candidate in{" "}
            <a className="underline" href="/admin/sources">
              Source discovery
            </a>
            .
          </p>
          <Button type="button" onClick={approve} disabled={pending}>
            Approve and add
          </Button>
        </>
      )}
      {source && (
        <>
          <p className="break-all text-sm text-muted-foreground">Feed: {source.feedUrl}</p>
          <Field>
            <FieldLabel htmlFor="source-name">Name</FieldLabel>
            <Input
              id="source-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              disabled={pending}
            />
          </Field>
          <FieldSet>
            <FieldLegend>Language</FieldLegend>
            <ToggleGroup
              value={language}
              onValueChange={setLanguage}
              variant="outline"
              disabled={pending}
            >
              <ToggleGroupItem value="fi">Finnish</ToggleGroupItem>
              <ToggleGroupItem value="en">English</ToggleGroupItem>
            </ToggleGroup>
          </FieldSet>
          <Button
            type="button"
            onClick={submit}
            disabled={pending || !name.trim() || language.length !== 1}
          >
            Submit for review
          </Button>
        </>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      )}
      {message && <p role="status">{message}</p>}
    </FieldGroup>
  );
}
