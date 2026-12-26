import { AlreadyDecidedError, NotEscalatedError } from "../runs/errors.ts";
import type { DataSource, ReviewDecision } from "../runs/types.ts";

const MAX_REVIEWER = 100;
const MAX_CORRECTION = 2000;

export interface ReviewFormState {
  /** The decision now on the run, once there is one */
  decision: ReviewDecision | null;
  message: string | null;
  /** What was typed, so a rejected form keeps it */
  values: { reviewer: string; correction: string };
}

export const emptyReviewForm: ReviewFormState = {
  decision: null,
  message: null,
  values: { reviewer: "", correction: "" },
};

/** Validates a submitted review form and saves the decision. */
export async function recordReview(
  source: Pick<DataSource, "recordDecision">,
  form: FormData,
  now: Date,
): Promise<ReviewFormState> {
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const runId = field("runId");
  const verdict = field("verdict");
  const reviewer = field("reviewer");
  const correction = field("correction");
  const values = { reviewer, correction };
  const reject = (message: string) => ({ decision: null, message, values });

  if (!runId) return reject("No run was given.");
  if (verdict !== "approved" && verdict !== "corrected") {
    return reject("Choose approve or correct.");
  }
  if (!reviewer) return reject("Enter your name.");
  if (reviewer.length > MAX_REVIEWER) {
    return reject(`Keep your name under ${MAX_REVIEWER} characters.`);
  }
  if (verdict === "corrected" && !correction) {
    return reject("Say what should have happened.");
  }
  if (verdict === "corrected" && correction.length > MAX_CORRECTION) {
    return reject(`Keep the correction under ${MAX_CORRECTION} characters.`);
  }

  const decision: ReviewDecision = {
    verdict,
    reviewer,
    decidedAt: now.toISOString(),
    correction: verdict === "corrected" ? correction : null,
  };
  try {
    await source.recordDecision(runId, decision);
  } catch (error) {
    if (error instanceof AlreadyDecidedError) {
      return {
        decision: error.decision,
        message: "Someone had already reviewed this run. Yours was not saved.",
        values,
      };
    }
    if (error instanceof NotEscalatedError) {
      return reject("This run is not in the review queue.");
    }
    console.error("Could not record a review decision", error);
    return reject("Could not save the decision. Check the server logs.");
  }
  return { decision, message: null, values };
}
