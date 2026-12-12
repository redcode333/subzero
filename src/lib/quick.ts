// Offline / no-AI screens built straight from the computed data, plus a small client cache.
// The output uses only subscription ids and numbers computed in code, the same rule the model follows.

import type { Summary } from "./detect.ts";
import type { Subscription } from "./types.ts";

export type QuickKind = "overview" | "renews" | "cut" | "remind" | "prices";

export const STARTERS = [
  "Give me an overview of my subscriptions",
  "What renews this week?",
  "What can I cut to save money?",
  "Remind me before every renewal over ₹500",
  "Which prices went up?",
];

/** The starter questions that have a quick screen. Any other question gets the overview plus the busy card. */
export const STARTER_KINDS: Record<string, QuickKind> = {
  [STARTERS[0]]: "overview",
  [STARTERS[1]]: "renews",
  [STARTERS[2]]: "cut",
  [STARTERS[3]]: "remind",
  [STARTERS[4]]: "prices",
};

export function quickKindFor(question: string): QuickKind | null {
  return STARTER_KINDS[question.trim()] ?? null;
}

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
/** OpenUI string literal. JSON string escaping matches the language's double-quote rules. */
const lit = (s: string) => JSON.stringify(s);
const list = (ids: string[]) => `[${ids.map(lit).join(", ")}]`;

const FOLLOW_UPS = [
  "What renews this week?",
  "What can I cut to save money?",
  "Remind me before every renewal over ₹500",
  "Which prices went up?",
];

function followUps(questions: string[]) {
  return `fu = FollowUps([${questions.map(lit).join(", ")}])`;
}

/** Builds the OpenUI Lang for one quick screen. Returns a complete program with root = Canvas(...). */
export function quickScreen(kind: QuickKind, subs: Subscription[], summary: Summary): string {
  const ids = subs.map((s) => s.id);
  const hikes = summary.priceHikes;

  if (kind === "overview") {
    const stats = `stats = Stats([{label: "Monthly", value: ${lit(money(summary.monthlyTotal))}, tone: "bad"}, {label: "Yearly", value: ${lit(money(summary.yearlyTotal))}}, {label: "Subscriptions", value: ${lit(String(summary.count))}}, {label: "Due this week", value: ${lit(String(summary.dueSoon.length))}, tone: "warn"}])`;
    const table = `table = SubscriptionTable("All subscriptions", ${list(ids)}, "Quick view, computed on this device")`;
    const bars = summary.byCategory.length
      ? `bars = BarChart("Spend by category", [${summary.byCategory.map((c) => `{label: ${lit(c.label)}, value: ${c.value}}`).join(", ")}], "₹")`
      : "";
    const insight = hikes.length
      ? `insight = Insight("warn", ${lit("Price increases")}, ${lit(`${hikes.length} subscription${hikes.length === 1 ? "" : "s"} went up recently. Check the table.`)})`
      : `insight = Insight("info", ${lit("No price increases")}, ${lit("Nothing went up in your data.")})`;
    const blocks = ["stats", "table", bars ? "bars" : "", "insight", "fu"].filter(Boolean);
    return [
      `root = Canvas(${lit("Your subscriptions")}, ${lit("Quick view: AI is busy, so this is computed on your device")}, [${blocks.join(", ")}])`,
      stats,
      table,
      bars,
      insight,
      followUps(FOLLOW_UPS),
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (kind === "renews") {
    const due = summary.dueSoon;
    if (!due.length) {
      return [
        `root = Canvas(${lit("What renews this week")}, ${lit("Quick view")}, [msg, fu])`,
        `msg = Message(${lit("Nothing renews in the next 7 days.")})`,
        followUps(FOLLOW_UPS),
      ].join("\n");
    }
    return [
      `root = Canvas(${lit("What renews this week")}, ${lit(`${due.length} due in the next 7 days`)}, [timeline, fu])`,
      `timeline = RenewalTimeline(${lit("Upcoming renewals")}, ${list(due.map((s) => s.id))})`,
      followUps(FOLLOW_UPS),
    ].join("\n");
  }

  if (kind === "cut") {
    return [
      `root = Canvas(${lit("Where to cut")}, ${lit("Toggle off what you don't use. Quick view.")}, [sim, fu])`,
      `sim = SavingsSimulator(${lit("Cut candidates")}, ${list(ids)}, ${list(hikes.map((s) => s.id))})`,
      followUps(FOLLOW_UPS),
    ].join("\n");
  }

  if (kind === "remind") {
    const big = subs.filter((s) => s.amount > 500).map((s) => s.id);
    if (!big.length) {
      return [
        `root = Canvas(${lit("Renewal reminders")}, ${lit("Quick view")}, [msg, fu])`,
        `msg = Message(${lit("No renewal over ₹500 in your data.")})`,
        followUps(FOLLOW_UPS),
      ].join("\n");
    }
    return [
      `root = Canvas(${lit("Renewal reminders")}, ${lit("Charges over ₹500")}, [plan, fu])`,
      `plan = ReminderPlan(${lit("Renewals over ₹500")}, ${list(big)})`,
      followUps(FOLLOW_UPS),
    ].join("\n");
  }

  // prices
  if (!hikes.length) {
    return [
      `root = Canvas(${lit("Price changes")}, ${lit("Quick view")}, [msg, fu])`,
      `msg = Message(${lit("No price increases in your data.")})`,
      followUps(FOLLOW_UPS),
    ].join("\n");
  }
  const shown = hikes.slice(0, 4);
  const spots = shown.map(
    (s, i) => `spot${i} = Spotlight(${lit(s.id)}, ${lit(`${s.name} went up`)}, ${lit(`Was ${money(s.priceChange!.from)}, now ${money(s.priceChange!.to)} a month.`)})`,
  );
  return [
    `root = Canvas(${lit("Price increases")}, ${lit("Quick view")}, [${shown.map((_, i) => `spot${i}`).join(", ")}, fu])`,
    ...spots,
    followUps(FOLLOW_UPS),
  ].join("\n");
}

/** Short stable hash of the data the answer depends on. Same data, same fingerprint. */
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

/** In-memory cache of model answers, keyed by question + data fingerprint. Repeat clicks cost no quota. */
const CACHE_LIMIT = 50;
const cache = new Map<string, string>();

export function cachedAnswer(key: string): string | undefined {
  return cache.get(key);
}

export function storeAnswer(key: string, text: string) {
  if (!text.trim()) return;
  if (cache.has(key)) cache.delete(key);
  cache.set(key, text);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
}
