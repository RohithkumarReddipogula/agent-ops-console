"use client";

import { useActionState } from "react";
import { emptyReviewForm } from "@/lib/review/record";
import { submitReview } from "./actions";
import { Decision } from "./decision";

export function ReviewForm({ runId }: { runId: string }) {
  const [state, action, pending] = useActionState(
    submitReview,
    emptyReviewForm,
  );

  if (state.decision) {
    return (
      <div role="status">
        {state.message && (
          <p className="mb-1 text-amber-700 dark:text-amber-400">
            {state.message}
          </p>
        )}
        <Decision decision={state.decision} />
      </div>
    );
  }

  const input =
    "mt-1 block w-full rounded border border-foreground/20 bg-transparent px-2 py-1.5";
  const button =
    "rounded border border-foreground/20 px-3 py-1.5 disabled:opacity-50";

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="runId" value={runId} />
      <label className="block max-w-xs">
        Your name
        <input
          name="reviewer"
          required
          maxLength={100}
          autoComplete="name"
          defaultValue={state.values.reviewer}
          className={input}
        />
      </label>
      <label className="block">
        Correction{" "}
        <span className="text-foreground/60">(needed only to correct)</span>
        <textarea
          name="correction"
          rows={2}
          maxLength={2000}
          defaultValue={state.values.correction}
          className={input}
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          name="verdict"
          value="approved"
          disabled={pending}
          className={button}
        >
          Approve
        </button>
        <button
          type="submit"
          name="verdict"
          value="corrected"
          disabled={pending}
          className={button}
        >
          Correct
        </button>
      </div>
      {state.message && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          {state.message}
        </p>
      )}
    </form>
  );
}
