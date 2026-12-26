"use client";

export default function ReviewError({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">
        Review queue
      </h1>
      <p className="mb-4 text-sm text-foreground/60">
        Could not load the queue. Check the server logs for details.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="rounded border border-foreground/20 px-3 py-1.5 text-sm"
      >
        Try again
      </button>
    </main>
  );
}
