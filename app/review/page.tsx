import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  getDataSource,
  type ContextLine,
  type Escalation,
  type EscalationEvent,
} from "@/lib/runs";
import { formatStartTime } from "../runs/format";
import { Decision } from "./decision";
import { ReviewForm } from "./review-form";

export const metadata: Metadata = { title: "Review queue" };

export default function ReviewPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link href="/runs" className="text-sm text-foreground/60 hover:underline">
        ← Runs
      </Link>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight">
        Review queue
      </h1>
      <Suspense
        fallback={
          <p className="py-12 text-foreground/60">Loading escalations…</p>
        }
      >
        <Queue />
      </Suspense>
    </main>
  );
}

async function Queue() {
  // Fetch per request, never at build time.
  await connection();
  const escalations = await getDataSource().getEscalations();
  const pending = escalations.filter((e) => !e.decision);
  const reviewed = escalations.filter((e) => e.decision);

  return (
    <>
      <Section title="Waiting for review" items={pending}>
        Nothing is waiting. A run appears here when the agent takes a message
        for staff or hands the call to a human.
      </Section>
      <Section title="Reviewed" items={reviewed}>
        No reviews yet.
      </Section>
    </>
  );
}

function Section({
  title,
  items,
  children,
}: {
  title: string;
  items: Escalation[];
  children: React.ReactNode;
}) {
  return (
    <section className="mb-10 text-sm">
      <h2 className="mb-3 font-medium text-foreground/60">
        {title} ({items.length})
      </h2>
      {items.length === 0 ? (
        <p className="text-foreground/60">{children}</p>
      ) : (
        <ul className="space-y-4">
          {items.map((e) => (
            <Item key={e.run.id} escalation={e} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Item({ escalation }: { escalation: Escalation }) {
  const { run, events, context, omittedContextCount, decision } = escalation;

  return (
    <li className="rounded border border-foreground/15 p-4">
      <h3 className="font-medium">
        <Link
          href={`/runs/${encodeURIComponent(run.id)}`}
          className="underline underline-offset-4"
        >
          {run.agentName}
        </Link>
        <span className="ml-2 font-normal text-foreground/60">
          {formatStartTime(run.startTime)} UTC
        </span>
      </h3>

      <h4 className="mt-3 font-medium">Escalated on</h4>
      {events.map((event) => (
        <Event key={event.stepId} event={event} />
      ))}

      <h4 className="mt-3 font-medium">Leading up to it</h4>
      {omittedContextCount > 0 && (
        <p className="text-foreground/60">
          {omittedContextCount} earlier steps are on the run page.
        </p>
      )}
      {context.length === 0 ? (
        <p className="text-foreground/60">No earlier steps were recorded.</p>
      ) : (
        <ol className="mt-1 space-y-1">
          {context.map((line) => (
            <Line key={line.stepId} line={line} />
          ))}
        </ol>
      )}

      <div className="mt-4 border-t border-foreground/10 pt-3">
        {decision ? (
          <Decision decision={decision} />
        ) : (
          <ReviewForm runId={run.id} />
        )}
      </div>
    </li>
  );
}

const HANDOVER_REASONS: Record<string, string> = {
  crisis: "Crisis: emergency or suicide risk",
  human_request: "Caller asked for a human",
  handover_strikes: "Agent could not understand the caller",
};

function Event({ event }: { event: EscalationEvent }) {
  if (event.kind === "handover") {
    const { reason } = event;
    return (
      <p className="mt-1">
        Handover to a human at <Time iso={event.time} />
        <span className="ml-2 font-medium">
          {reason === null
            ? "Reason not recorded"
            : (HANDOVER_REASONS[reason] ?? reason)}
        </span>
      </p>
    );
  }

  return (
    <div className="mt-1">
      <p>
        Message for staff at <Time iso={event.time} />
        {event.failed && (
          <span className="ml-2 font-medium text-red-700 dark:text-red-400">
            Failed: staff may not have been told
          </span>
        )}
      </p>
      {event.input || event.output ? (
        <dl className="mt-1 space-y-1">
          <Field label="Details" text={event.input} />
          <Field label="Result" text={event.output} />
        </dl>
      ) : (
        <p className="text-foreground/60">
          The agent did not send the message details.
        </p>
      )}
    </div>
  );
}

function Time({ iso }: { iso: string }) {
  return <time dateTime={iso}>{formatStartTime(iso)}</time>;
}

function Field({ label, text }: { label: string; text: string | null }) {
  if (!text) return null;
  return (
    <div className="flex gap-2">
      <dt className="w-16 shrink-0 text-foreground/60">{label}</dt>
      <dd className="min-w-0 break-words whitespace-pre-wrap">{text}</dd>
    </div>
  );
}

function Line({ line }: { line: ContextLine }) {
  const label = { caller: "Caller", agent: "Agent", tool: "Tool", other: "Step" };
  return (
    <li className="flex gap-2">
      <span className="w-16 shrink-0 text-foreground/60">
        {label[line.kind]}
      </span>
      <span className="min-w-0 break-words whitespace-pre-wrap">
        {(line.kind === "tool" || line.kind === "other") && (
          <span className="mr-2 font-medium">{line.name}</span>
        )}
        {line.isError && (
          <span className="mr-2 text-red-700 dark:text-red-400">Error</span>
        )}
        {line.text ?? (
          <span className="text-foreground/60">content not captured</span>
        )}
      </span>
    </li>
  );
}
