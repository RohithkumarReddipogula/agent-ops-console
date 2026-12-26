"use server";

import { recordReview, type ReviewFormState } from "@/lib/review/record";
import { getDataSource } from "@/lib/runs";

// Like the pages, this has no authentication: see the README.
export async function submitReview(
  _previous: ReviewFormState,
  form: FormData,
): Promise<ReviewFormState> {
  // No refresh: Langfuse ingests scores asynchronously, so an immediate reread
  // could still show the run as pending. The form shows what was saved.
  return recordReview(getDataSource(), form, new Date());
}
