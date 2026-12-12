export type Cycle = "weekly" | "monthly" | "quarterly" | "yearly";

export interface Transaction {
  /** ISO date, YYYY-MM-DD */
  date: string;
  description: string;
  /** Positive number = money that left the account */
  amount: number;
  source: "csv" | "gmail" | "sample";
}

export interface Subscription {
  id: string;
  name: string;
  category: string;
  amount: number;
  cycle: Cycle;
  monthlyCost: number;
  yearlyCost: number;
  firstSeen: string;
  lastCharged: string;
  nextCharge: string;
  chargeCount: number;
  confidence: "high" | "low";
  priceChange?: { from: number; to: number };
}

export type SubStatus = "keep" | "cancel" | "review";
