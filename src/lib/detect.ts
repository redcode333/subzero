import { identifyMerchant } from "./merchants.ts";
import type { Cycle, Subscription, Transaction } from "./types.ts";

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(iso + "T00:00:00Z");
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const CYCLES: { cycle: Cycle; min: number; max: number; days: number; perMonth: number }[] = [
  { cycle: "weekly", min: 5, max: 9, days: 7, perMonth: 52 / 12 },
  { cycle: "monthly", min: 25, max: 36, days: 30, perMonth: 1 },
  { cycle: "quarterly", min: 82, max: 98, days: 91, perMonth: 1 / 3 },
  { cycle: "yearly", min: 340, max: 390, days: 365, perMonth: 1 / 12 },
];

function addCycle(iso: string, cycle: Cycle): string {
  const d = new Date(iso + "T00:00:00Z");
  if (cycle === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  if (cycle === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  if (cycle === "quarterly") d.setUTCMonth(d.getUTCMonth() + 3);
  if (cycle === "yearly") d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

/** Roll the next charge date forward until it is on/after `today`. */
function nextAfter(lastCharged: string, cycle: Cycle, today: string): string {
  let next = addCycle(lastCharged, cycle);
  for (let i = 0; i < 60 && next < today; i++) next = addCycle(next, cycle);
  return next;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Find recurring charges.
 * - 2+ charges from the same merchant at a regular interval with similar amounts -> high confidence.
 * - A single charge from a well-known subscription merchant -> low confidence, assumed monthly.
 */
export function detectSubscriptions(transactions: Transaction[], today = toIso(Date.now())): Subscription[] {
  const groups = new Map<string, { name: string; category: string; known: boolean; txns: Transaction[] }>();
  for (const t of transactions) {
    if (!(t.amount > 0)) continue;
    const m = identifyMerchant(t.description);
    const g = groups.get(m.key) ?? { name: m.name, category: m.category, known: m.known, txns: [] };
    g.txns.push(t);
    groups.set(m.key, g);
  }

  const subs: Subscription[] = [];
  for (const [key, g] of groups) {
    const txns = [...g.txns].sort((a, b) => a.date.localeCompare(b.date));
    // Collapse same-day duplicates (e.g. the same receipt seen in CSV and Gmail).
    const unique = txns.filter((t, i) => i === 0 || !(t.date === txns[i - 1].date && Math.abs(t.amount - txns[i - 1].amount) < 1));
    const last = unique[unique.length - 1];

    if (unique.length >= 2) {
      // Only look at charges close to the latest amount, so one-off purchases at the same shop don't break it.
      // Known subscription brands may change price (allow 35%); unknown merchants must charge
      // nearly the same amount 3+ times, so regular food orders or fuel don't show up.
      const ref = median(unique.slice(-4).map((t) => t.amount));
      const tolerance = g.known ? 0.35 : 0.05;
      const similar = unique.filter((t) => Math.abs(t.amount - ref) / ref <= tolerance);
      if (similar.length >= (g.known ? 2 : 3)) {
        const gaps = similar.slice(1).map((t, i) => (toTime(t.date) - toTime(similar[i].date)) / DAY);
        const gap = median(gaps);
        const match = CYCLES.find((c) => gap >= c.min && gap <= c.max);
        const regular = match && gaps.filter((x) => x >= match.min * 0.8 && x <= match.max * 1.2).length >= Math.ceil(gaps.length * 0.6);
        if (match && regular) {
          const lastSimilar = similar[similar.length - 1];
          const amount = lastSimilar.amount;
          const first = similar[0].amount;
          subs.push({
            id: slug(key),
            name: g.name,
            category: g.category,
            amount,
            cycle: match.cycle,
            monthlyCost: round(amount * match.perMonth),
            yearlyCost: round(amount * match.perMonth * 12),
            firstSeen: similar[0].date,
            lastCharged: lastSimilar.date,
            nextCharge: nextAfter(lastSimilar.date, match.cycle, today),
            chargeCount: similar.length,
            confidence: "high",
            priceChange: Math.abs(amount - first) >= 1 ? { from: first, to: amount } : undefined,
          });
          continue;
        }
      }
    }

    if (g.known) {
      subs.push({
        id: slug(key),
        name: g.name,
        category: g.category,
        amount: last.amount,
        cycle: "monthly",
        monthlyCost: round(last.amount),
        yearlyCost: round(last.amount * 12),
        firstSeen: unique[0].date,
        lastCharged: last.date,
        nextCharge: nextAfter(last.date, "monthly", today),
        chargeCount: unique.length,
        confidence: "low",
      });
    }
  }

  return subs.sort((a, b) => b.monthlyCost - a.monthlyCost);
}

export function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sub";
}

export interface Summary {
  count: number;
  monthlyTotal: number;
  yearlyTotal: number;
  byCategory: { label: string; value: number }[];
  dueSoon: Subscription[];
  priceHikes: Subscription[];
}

export function summarize(subs: Subscription[], today = toIso(Date.now())): Summary {
  const byCat = new Map<string, number>();
  for (const s of subs) byCat.set(s.category, (byCat.get(s.category) ?? 0) + s.monthlyCost);
  const inAWeek = toIso(toTime(today) + 7 * DAY);
  return {
    count: subs.length,
    monthlyTotal: round(subs.reduce((a, s) => a + s.monthlyCost, 0)),
    yearlyTotal: round(subs.reduce((a, s) => a + s.yearlyCost, 0)),
    byCategory: [...byCat].map(([label, value]) => ({ label, value: round(value) })).sort((a, b) => b.value - a.value),
    dueSoon: subs.filter((s) => s.nextCharge >= today && s.nextCharge <= inAWeek),
    priceHikes: subs.filter((s) => s.priceChange && s.priceChange.to > s.priceChange.from),
  };
}
