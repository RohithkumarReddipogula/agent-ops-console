/**
 * Synthetic runs for demo mode. Every agent, caller and figure here is made up.
 * They are built as observations so that they go through the same mapping as
 * real traces.
 */
import type { TraceObservation } from "./mapping.ts";
import type { Outcome } from "./types.ts";

const RECEPTION = "demo-reception";
const BILLING = "demo-billing";

/** Demo agents have their own budgets, so budgets.config.ts stays yours. */
export const demoBudgetsUsd: Record<string, number> = {
  [RECEPTION]: 0.5,
  [BILLING]: 0.1,
};

interface DemoStep {
  name: string;
  type: "SPAN" | "GENERATION" | "TOOL";
  ms: number;
  /** Silence before the step, e.g. while the caller is thinking */
  pauseMs: number;
  cost?: number;
  model?: string;
  provider?: string;
  tokens?: [input: number, output: number];
  input?: unknown;
  output?: unknown;
  reason?: string;
  error?: boolean;
  outcome?: Outcome;
}

export interface DemoRun {
  id: string;
  agent: string;
  /** 0 or unset is today */
  daysAgo?: number;
  /**
   * When the call started, from 0 to 1: of today so far, or of a whole
   * earlier day
   */
  at: number;
  /** Multiplies every step's cost, so that similar calls don't cost the same */
  costScale: number;
  /** No step reports a cost, as when the model has no known price */
  unpriced?: boolean;
  steps: DemoStep[];
}

const stt = (text: string, ms = 420, pauseMs = 2600): DemoStep => ({
  name: "stt",
  type: "SPAN",
  ms,
  pauseMs,
  cost: 0.0009,
  provider: "demo-stt",
  output: text,
});

const llm = (
  text: string,
  ms = 780,
  tokens: [number, number] = [1450, 46],
  cost = 0.0021,
): DemoStep => ({
  name: "llm",
  type: "GENERATION",
  ms,
  pauseMs: 40,
  cost,
  model: "demo-llm-small",
  provider: "demo-llm",
  tokens,
  output: text,
});

const tts = (ms = 310): DemoStep => ({
  name: "tts",
  type: "SPAN",
  ms,
  pauseMs: 20,
  cost: 0.0038,
  provider: "demo-tts",
});

const tool = (
  name: string,
  input: unknown,
  output: string,
  ms = 240,
): DemoStep => ({
  name: `tool:${name}`,
  type: "TOOL",
  ms,
  pauseMs: 30,
  input,
  output,
});

const handover = (reason: string): DemoStep => ({
  name: "handover",
  type: "SPAN",
  ms: 90,
  pauseMs: 10,
  reason,
});

const ended = (outcome: Outcome): DemoStep => ({
  name: "outcome",
  type: "SPAN",
  ms: 5,
  pauseMs: 400,
  outcome,
});

/** A caller turn and the agent's spoken reply. */
const turn = (caller: string, agent: string, ms?: number): DemoStep[] => [
  stt(caller),
  llm(agent, ms),
  tts(),
];

const handWritten: DemoRun[] = [
  {
    id: "demo-run-booking",
    agent: RECEPTION,
    at: 0.08,
    costScale: 1.04,
    steps: [
      ...turn("Hi, I'd like to book a check-up.", "Of course. Which day suits you?"),
      stt("Next Tuesday morning, if possible."),
      tool("find_slots", { day: "Tuesday", part: "morning" }, "09:20, 11:00", 380),
      llm("I have 9:20 or 11. Which would you like?", 690),
      tts(),
      stt("9:20 please."),
      tool("book_appointment", { slot: "Tuesday 09:20" }, "Booked", 520),
      llm("Done. See you Tuesday at 9:20.", 610),
      tts(),
    ],
  },
  {
    id: "demo-run-opening-hours",
    agent: RECEPTION,
    at: 0.17,
    costScale: 0.93,
    steps: turn("Are you open on Friday afternoon?", "Yes, until 4 pm on Fridays.", 540),
  },
  {
    id: "demo-run-take-message",
    agent: RECEPTION,
    at: 0.29,
    costScale: 1.11,
    steps: [
      ...turn("Can someone call me about my repeat prescription?", "I can take a message. What name should I put?"),
      stt("Alex Example."),
      tool(
        "take_message",
        { name: "Alex Example", message: "Call back about a repeat prescription" },
        "Message saved for staff",
        310,
      ),
      llm("I've passed that on. Someone will call you back.", 720),
      tts(),
    ],
  },
  {
    id: "demo-run-reschedule",
    agent: RECEPTION,
    at: 0.38,
    costScale: 0.97,
    steps: [
      ...turn("I need to move my appointment.", "Sure. What would you like to move it to?"),
      stt("Thursday afternoon."),
      tool("find_slots", { day: "Thursday", part: "afternoon" }, "14:40", 410),
      llm("14:40 is free on Thursday. Shall I move it?", 830),
      tts(),
      stt("Yes please."),
      tool("move_appointment", { to: "Thursday 14:40" }, "Moved", 460),
      llm("Moved. You're booked for Thursday at 14:40.", 650),
      tts(),
    ],
  },
  {
    id: "demo-run-handover-human",
    agent: RECEPTION,
    at: 0.49,
    costScale: 1.07,
    steps: [
      ...turn("I have a question about a referral letter.", "I can help with that. What would you like to know?"),
      stt("Actually, can I just speak to a person?"),
      handover("human_request"),
      llm("Of course, I'm putting you through now.", 560),
      tts(),
    ],
  },
  {
    id: "demo-run-invoice",
    agent: BILLING,
    at: 0.57,
    costScale: 0.9,
    steps: [
      ...turn("What is this charge on my invoice?", "Let me look that up."),
      tool("lookup_invoice", { invoice: "DEMO-1042" }, "One consultation fee", 640),
      llm("It's the fee for one consultation.", 900, [2900, 61], 0.004),
      tts(),
    ],
  },
  {
    id: "demo-run-failed",
    agent: RECEPTION,
    at: 0.66,
    costScale: 1.02,
    steps: [
      ...turn("I'd like to cancel tomorrow's appointment.", "One moment while I find it."),
      {
        ...tool("cancel_appointment", { day: "tomorrow" }, "Calendar service timed out", 5000),
        error: true,
      },
    ],
  },
  {
    // Long history re-sent to a large model: takes demo-billing over budget.
    id: "demo-run-over-budget",
    agent: BILLING,
    at: 0.74,
    costScale: 1.05,
    steps: [
      stt("I want to go through every invoice from this year.", 610),
      tool("lookup_invoice", { year: "all" }, "38 invoices", 2100),
      llm("I found 38 invoices. Let's start with January.", 4200, [41000, 900], 0.062),
      tts(640),
      stt("Can you compare them all with what I paid?"),
      tool("lookup_payments", { year: "all" }, "36 payments", 1900),
      llm("Two invoices have no matching payment.", 5100, [58000, 1200], 0.089),
      tts(580),
    ],
  },
  {
    id: "demo-run-handover-crisis",
    agent: RECEPTION,
    at: 0.83,
    costScale: 0.95,
    steps: [
      stt("My chest really hurts and I can't breathe properly.", 450),
      handover("crisis"),
      llm("Please call emergency services now. I'm also connecting you to staff.", 480),
      tts(),
    ],
  },
  {
    id: "demo-run-directions",
    agent: RECEPTION,
    at: 0.93,
    costScale: 1.13,
    steps: turn("Is there parking at the practice?", "Yes, behind the building.", 590),
  },
];

/** How each hand-written call ended. */
const handWrittenOutcomes: Record<string, Outcome> = {
  "demo-run-booking": "booked",
  "demo-run-opening-hours": "info_given",
  "demo-run-take-message": "message_taken",
  "demo-run-reschedule": "booked",
  "demo-run-handover-human": "handover",
  "demo-run-invoice": "info_given",
  "demo-run-failed": "abandoned",
  "demo-run-over-budget": "info_given",
  "demo-run-handover-crisis": "handover",
  "demo-run-directions": "info_given",
};

/** One plausible call per outcome, for filling in the other days. */
function sampleSteps(outcome: Outcome, n: number): DemoStep[] {
  switch (outcome) {
    case "booked":
      return [
        ...turn("I'd like an appointment, please.", "Which day suits you?"),
        stt("Wednesday, if you can."),
        tool("find_slots", { day: "Wednesday" }, "10:00, 15:20", 390),
        llm("I have 10:00 or 15:20.", 700),
        tts(),
        stt("10 is good."),
        tool("book_appointment", { slot: "Wednesday 10:00" }, "Booked", 500),
        llm("Done. See you Wednesday at 10.", 620),
        tts(),
      ];
    case "cancelled":
      return [
        ...turn("I need to cancel my appointment.", "Let me find it."),
        tool("cancel_appointment", { day: "Friday" }, "Cancelled", 430),
        llm("Your Friday appointment is cancelled.", 640),
        tts(),
      ];
    case "message_taken":
      return [
        ...turn("Could someone ring me about my results?", "I'll take a message. Your name?"),
        stt("Sam Sample."),
        tool(
          "take_message",
          { name: "Sam Sample", message: "Call back about results" },
          "Message saved for staff",
          300,
        ),
        llm("I've passed that on.", 660),
        tts(),
      ];
    case "info_given":
      return turn("What are your opening hours?", "Weekdays from 8, Fridays until 4.", 560);
    case "handover": {
      // Mostly callers asking for a person, sometimes not being understood.
      const unclear = n % 3 === 2;
      return [
        ...turn("It's about a form I was sent.", "What would you like to know?"),
        stt(unclear ? "(unintelligible)" : "Can I talk to a person, please?"),
        handover(unclear ? "handover_strikes" : "human_request"),
        llm("I'm putting you through now.", 540),
        tts(),
      ];
    }
    case "abandoned":
      return [
        ...turn("Do you have anything this week?", "I have Thursday at 11:40."),
        stt("Hm, I'll call back."),
      ];
    case "error":
      return [
        stt("Hello, I'm calling about an appointment."),
        { ...llm("", 6000, [1450, 0], 0.0003), error: true },
      ];
  }
}

/** Calls per outcome on one day; outcomes left out had none. */
type Mix = Partial<Record<Outcome, number>>;

const mix = (
  booked: number,
  cancelled: number,
  message_taken: number,
  info_given: number,
  handover: number,
  abandoned: number,
  error = 0,
): Mix => ({ booked, cancelled, message_taken, info_given, handover, abandoned, error });

/**
 * Indexed by days ago. A steady mix for ten days, then handovers climb over the
 * last three days and today, so that the outcomes view has something to show.
 * Today's entry comes on top of the hand-written calls.
 */
const dailyMix: Mix[] = [
  mix(1, 0, 0, 0, 5, 0),
  mix(3, 1, 1, 2, 6, 1, 1),
  mix(3, 1, 2, 3, 4, 1),
  mix(4, 1, 2, 3, 3, 1),
  mix(4, 1, 2, 4, 1, 1),
  mix(4, 2, 2, 3, 1, 1),
  mix(5, 1, 2, 3, 1, 1),
  mix(5, 1, 2, 3, 1, 1),
  mix(4, 1, 1, 4, 1, 2),
  mix(5, 1, 2, 3, 0, 1),
  mix(4, 1, 2, 3, 1, 1, 1),
  mix(5, 2, 1, 3, 1, 1),
  mix(4, 1, 2, 4, 1, 1),
  mix(5, 1, 2, 3, 1, 1),
];

function sampleDay(counts: Mix, daysAgo: number): DemoRun[] {
  const pending = Object.entries(counts).flatMap(([outcome, count]) =>
    Array<Outcome>(count).fill(outcome as Outcome),
  );
  // Shuffle the same way every time, so that one outcome's calls aren't all in
  // a row.
  const key = (i: number) => (i * 0.618) % 1;
  const outcomes = pending
    .map((outcome, i) => [key(i), outcome] as const)
    .sort(([a], [b]) => a - b)
    .map(([, outcome]) => outcome);
  return outcomes.map((outcome, i) => {
    const n = daysAgo * 20 + i;
    const slot = (i + 0.5) / outcomes.length;
    return {
      id: `demo-day-${daysAgo}-call-${i + 1}`,
      agent: RECEPTION,
      daysAgo,
      // Office hours on earlier days; spread over today so far.
      at: daysAgo === 0 ? slot : 0.33 + 0.42 * slot,
      // Spread by the golden ratio, so that neighbours don't cost the same.
      costScale: 0.8 + 0.45 * ((n * 0.618) % 1),
      // A few earlier calls lost their cost, so that the outcomes view has
      // something to leave out. Today's spend stays complete.
      unpriced: daysAgo > 0 && n % 23 === 0,
      steps: [...sampleSteps(outcome, n), ended(outcome)],
    };
  });
}

export const demoRuns: DemoRun[] = [
  ...handWritten.map((run) => ({
    ...run,
    steps: [...run.steps, ended(handWrittenOutcomes[run.id])],
  })),
  ...dailyMix.flatMap(sampleDay),
];

/** The observations of one demo call that started at `start` (epoch ms). */
export function demoTrace(run: DemoRun, start: number): TraceObservation[] {
  const iso = (ms: number) => new Date(ms).toISOString();
  const rootId = `${run.id}-root`;
  let clock = start;

  const steps = run.steps.map((step, i): TraceObservation => {
    const begin = clock + step.pauseMs;
    clock = begin + step.ms;
    return {
      id: `${run.id}-step-${i + 1}`,
      traceId: run.id,
      parentObservationId: rootId,
      type: step.type,
      name: step.name,
      level: step.error ? "ERROR" : "DEFAULT",
      startTime: iso(begin),
      endTime: iso(clock),
      totalCost:
        step.cost === undefined || run.unpriced
          ? null
          : step.cost * run.costScale,
      model: step.model ?? null,
      usageDetails: step.tokens && {
        input: step.tokens[0],
        output: step.tokens[1],
      },
      metadata: {
        provider: step.provider,
        reason: step.reason,
        outcome: step.outcome,
      },
      input: step.input,
      output: step.output,
    };
  });

  const root: TraceObservation = {
    id: rootId,
    traceId: run.id,
    parentObservationId: null,
    type: "SPAN",
    name: run.agent,
    traceName: run.agent,
    level: "DEFAULT",
    startTime: iso(start),
    endTime: iso(clock),
  };
  return [root, ...steps];
}
