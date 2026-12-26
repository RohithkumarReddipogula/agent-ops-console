import { connection } from "next/server";
import { isDemoMode } from "@/lib/runs";

export async function DemoBanner() {
  // Read the environment per request: a build must not decide this.
  await connection();
  if (!isDemoMode()) return null;

  return (
    <p
      role="note"
      className="border-b border-amber-500/40 bg-amber-500/15 px-6 py-2 text-center text-sm"
    >
      Demo mode: all data shown here is synthetic.
    </p>
  );
}
