import type { Transaction } from "./types.ts";

/** A fake 13-month statement generated relative to today, so the demo always has renewals "coming up". */
export function sampleTransactions(todayIso = new Date().toISOString().slice(0, 10)): Transaction[] {
  const today = new Date(todayIso + "T00:00:00Z");
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const daysAgo = (n: number) => {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - n);
    return d;
  };
  const out: Transaction[] = [];
  const add = (d: Date, description: string, amount: number) => {
    if (d <= today) out.push({ date: iso(d), description, amount, source: "sample" });
  };

  // Monthly subscriptions: [description, amount, how many days ago the latest charge was, optional old price]
  const monthly: [string, number, number, number?][] = [
    ["UPI/NETFLIX ENTERTAINMENT/402918", 649, 26, 499],
    ["ACH D- SPOTIFY INDIA PVT LTD", 139, 12, 119],
    ["GOOGLE YOUTUBEPREMIUM", 149, 3],
    ["CULTFIT CUREFIT HEALTHCARE", 1499, 29],
    ["GOOGLE ONE STORAGE", 130, 18],
    ["OPENAI *CHATGPT SUBSCR", 1999, 8],
    ["SWIGGY ONE MEMBERSHIP", 149, 22],
    ["NOTION LABS INC", 840, 15],
  ];
  for (const [desc, amount, lastAgo, oldPrice] of monthly) {
    for (let k = 0; k < 6; k++) {
      const d = daysAgo(lastAgo);
      d.setUTCMonth(d.getUTCMonth() - k);
      add(d, desc, oldPrice !== undefined && k >= 3 ? oldPrice : amount);
    }
  }

  // Quarterly + yearly
  for (let k = 0; k < 3; k++) {
    const d = daysAgo(85);
    d.setUTCMonth(d.getUTCMonth() - 3 * k);
    add(d, "JIOHOTSTAR SUBSCRIPTION", 299);
  }
  for (let k = 0; k < 2; k++) {
    const d = daysAgo(360);
    d.setUTCFullYear(d.getUTCFullYear() - k);
    add(d, "AMAZON PRIME MEMBERSHIP", 1499);
  }

  // Everyday noise that should NOT be detected as subscriptions
  const noise: [string, number][] = [
    ["UPI/BIGBASKET/GROCERIES", 1840], ["UPI/UBER INDIA", 236], ["UPI/ZOMATO ORDER", 412], ["POS AMAZON.IN SHOPPING", 2199],
    ["UPI/RAJ MEDICALS", 380], ["UPI/INDIAN OIL PETROL", 1500], ["UPI/CHAI POINT", 90], ["UPI/MYNTRA", 1299],
  ];
  for (let i = 0; i < 70; i++) {
    const [desc, base] = noise[i % noise.length];
    add(daysAgo(3 + ((i * 37) % 180)), desc, Math.round(base * (0.6 + ((i * 13) % 10) / 10)));
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function sampleCsv(): string {
  const rows = sampleTransactions().map((t) => {
    const [y, m, d] = t.date.split("-");
    return `${d}/${m}/${y},"${t.description}",${t.amount.toFixed(2)},`;
  });
  return ["Date,Narration,Withdrawal Amt.,Deposit Amt.", ...rows].join("\n");
}
