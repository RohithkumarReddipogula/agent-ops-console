import type { ReviewDecision } from "@/lib/runs";
import { formatStartTime } from "../runs/format";

export function Decision({ decision }: { decision: ReviewDecision }) {
  return (
    <div>
      <p>
        <span className="font-medium capitalize">{decision.verdict}</span> by{" "}
        {decision.reviewer} on{" "}
        <time dateTime={decision.decidedAt}>
          {formatStartTime(decision.decidedAt)}
        </time>{" "}
        UTC
      </p>
      {decision.correction && (
        <p className="mt-1 whitespace-pre-wrap">{decision.correction}</p>
      )}
    </div>
  );
}
