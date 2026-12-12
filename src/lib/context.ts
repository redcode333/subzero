import type { Summary } from "./detect.ts";
import type { SubStatus, Subscription } from "./types.ts";

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Compact JSON the model sees each turn. Pre-formatted *Text fields stop it doing arithmetic. */
export function buildContext(subs: Subscription[], summary: Summary, statuses: Record<string, SubStatus>, remindedIds: string[]) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    today,
    currency: "INR",
    summary: {
      count: summary.count,
      monthlyTotalText: money(summary.monthlyTotal),
      yearlyTotalText: money(summary.yearlyTotal),
      dueThisWeekCount: summary.dueSoon.length,
      dueThisWeekIds: summary.dueSoon.map((s) => s.id),
      priceHikeIds: summary.priceHikes.map((s) => s.id),
      byCategory: summary.byCategory,
    },
    subscriptions: subs.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      priceText: `${money(s.amount)} ${s.cycle}`,
      monthlyCostText: money(s.monthlyCost),
      yearlyCostText: money(s.yearlyCost),
      monthlyCost: s.monthlyCost,
      lastCharged: s.lastCharged,
      nextCharge: s.nextCharge,
      timesCharged: s.chargeCount,
      sureItIsRecurring: s.confidence === "high",
      priceChangeText: s.priceChange ? `${money(s.priceChange.from)} -> ${money(s.priceChange.to)}` : undefined,
    })),
    statuses,
    alreadyRemindedIds: remindedIds,
  };
}
