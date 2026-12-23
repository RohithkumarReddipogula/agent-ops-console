import Link from "next/link";

export default function RunNotFound() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">
        Run not found
      </h1>
      <p className="mb-4 text-sm text-foreground/60">
        Langfuse has no observations for this run. A new run can take a moment
        to appear.
      </p>
      <Link href="/runs" className="text-sm underline underline-offset-4">
        Back to runs
      </Link>
    </main>
  );
}
