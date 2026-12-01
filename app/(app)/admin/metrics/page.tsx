import { CircleAlertIcon, DownloadIcon } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getSourceDiscoveryAdminUserId } from "@/lib/source-discovery-access";
import { createClient } from "@/lib/supabase/server";
import { getUsageMetrics, type MetricCell, type MetricsReport } from "@/lib/usage-metrics";

export const instant = true;

export default function MetricsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6">
      <Suspense
        fallback={
          <Skeleton className="h-48 w-full" role="status" aria-label="Loading usage metrics" />
        }
      >
        <MetricsContent />
      </Suspense>
    </main>
  );
}

async function MetricsContent() {
  const client = await createClient();
  if (!(await getSourceDiscoveryAdminUserId(client))) notFound();
  let report: MetricsReport;
  try {
    report = await getUsageMetrics(client);
  } catch {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon aria-hidden="true" />
        <AlertTitle>Usage metrics could not be loaded. Please try again.</AlertTitle>
      </Alert>
    );
  }
  return <MetricsView report={report} />;
}

const labels: Record<string, string> = {
  feed_pages: "Feed pages served",
  cards_served: "Cards served",
  clears: "Feedback clears",
  first_opens: "Recorded first opens",
  hidden_sources: "Sources currently hidden",
  preference_calls: "Preference-call reservations",
  like: "Like",
  not_interested: "Not interested",
  seen: "Seen",
  button: "Button",
  swipe: "Swipe",
  similar: "Similar",
  preference: "Preference",
  opened: "Opened",
  recent: "Recent",
  exploring: "Exploring",
};

function MetricValue({ cell, rate = false }: { cell: MetricCell; rate?: boolean }) {
  if (cell.suppressed)
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Suppressed</span>
      </>
    );
  if (cell.value === null)
    return (
      <>
        No data (n={cell.denominator}){" "}
        {cell.low_n && <Badge variant="secondary">few observations</Badge>}
      </>
    );
  return (
    <>
      {rate
        ? `${(cell.value * 100).toFixed(1)}% (n=${cell.denominator})`
        : cell.value.toLocaleString("en-US")}
      {rate && cell.low_n && (
        <>
          {" "}
          <Badge variant="secondary">few observations</Badge>
        </>
      )}
    </>
  );
}

function SectionTable({
  title,
  description,
  rows,
  rate = false,
}: {
  title: string;
  description?: string;
  rows: [string, MetricCell][];
  rate?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <Table aria-label={title}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{rate ? "Group" : "Measure"}</TableHead>
              <TableHead scope="col">{rate ? "Rate" : "Count"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([name, cell]) => (
              <TableRow key={name}>
                <TableHead scope="row">{labels[name] ?? name}</TableHead>
                <TableCell>
                  <MetricValue cell={cell} rate={rate} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function OutcomeTable({
  title,
  description,
  names,
  sections,
}: {
  title: string;
  description: string;
  names: readonly string[];
  sections: Record<string, Record<string, MetricCell>>;
}) {
  function cellFor(outcome: string, name: string) {
    const cell = sections[outcome]?.[name];
    if (!cell) throw new Error("Missing usage metric");
    return cell;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table aria-label={title}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Group</TableHead>
              <TableHead scope="col">Liked</TableHead>
              <TableHead scope="col">Disliked</TableHead>
              <TableHead scope="col">Opened</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {names.map((name) => (
              <TableRow key={name}>
                <TableHead scope="row">{labels[name] ?? name}</TableHead>
                {["liked", "disliked", "opened"].map((outcome) => (
                  <TableCell key={outcome}>
                    <MetricValue cell={cellFor(outcome, name)} rate />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function MetricsView({ report }: { report: MetricsReport }) {
  const end = new Date(report.generated_at);
  const start = new Date(end.getTime() - report.window_days * 24 * 60 * 60 * 1000);
  const s = report.sections;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Usage metrics</h1>
          <p className="text-sm text-muted-foreground">
            {report.basis === "own"
              ? "Your own usage (fewer than 3 users)"
              : `Aggregate usage · ${report.user_count_bucket} users`}
          </p>
        </div>
        <Button render={<a href="/admin/metrics/export" />} nativeButton={false} variant="outline">
          <DownloadIcon data-icon="inline-start" aria-hidden="true" />
          Download JSON
        </Button>
      </header>
      <p className="text-sm text-muted-foreground">
        Last 30 days: approximately {start.toISOString().slice(0, 10)} to{" "}
        {end.toISOString().slice(0, 10)} (UTC). Served means returned by the feed, not necessarily
        seen.
      </p>
      <Alert>
        <AlertTitle>Reading these figures</AlertTitle>
        <AlertDescription>
          — means suppressed for privacy. Rates use fully observed cards and 24-hour outcomes; few
          observations marks denominators below 20. Exploration is descriptive, not a causal
          comparison.
        </AlertDescription>
      </Alert>
      <SectionTable
        title="Activity"
        rows={Object.entries(s.activity)}
        description="Hidden sources are those still hidden; reservations include failed preference calls."
      />
      <SectionTable title="Feedback sets by kind" rows={Object.entries(s.sets_by_kind)} />
      <SectionTable title="Feedback sets by input" rows={Object.entries(s.sets_by_via)} />
      <SectionTable
        title="Quick-clear rate by kind"
        rows={Object.entries(s.quick_clear_by_kind)}
        rate
        description="A clear immediately following a set within 60 seconds; newer sets are excluded."
      />
      <SectionTable
        title="Quick-clear rate by input"
        rows={Object.entries(s.quick_clear_by_via)}
        rate
      />
      <OutcomeTable
        title="Outcomes by position"
        description="Rates per served card, grouped by card position."
        names={["1-5", "6-10", "11-20", "21-30", "31+"]}
        sections={{
          liked: s.position_liked,
          disliked: s.position_disliked,
          opened: s.position_opened,
        }}
      />
      <OutcomeTable
        title="Outcomes by reason"
        description="Opened means the first recorded open; later opens are not counted."
        names={["similar", "preference", "opened", "recent", "exploring"]}
        sections={{ liked: s.reason_liked, disliked: s.reason_disliked, opened: s.reason_opened }}
      />
    </div>
  );
}
