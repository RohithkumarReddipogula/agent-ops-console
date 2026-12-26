import type { ReviewDecision } from "./types.ts";

export class AlreadyDecidedError extends Error {
  readonly decision: ReviewDecision;

  constructor(decision: ReviewDecision) {
    super("This run has already been reviewed");
    this.decision = decision;
  }
}

export class NotEscalatedError extends Error {
  constructor(runId: string) {
    super(`Run ${runId} was not escalated`);
  }
}
