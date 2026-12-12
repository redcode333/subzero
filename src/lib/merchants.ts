/** Known subscription merchants: pattern -> display name + category. */
export const KNOWN_MERCHANTS: { match: RegExp; name: string; category: string }[] = [
  { match: /netflix/, name: "Netflix", category: "Entertainment" },
  { match: /spotify/, name: "Spotify", category: "Music" },
  { match: /youtube ?premium|youtubepremium|google ?youtube/, name: "YouTube Premium", category: "Entertainment" },
  { match: /hotstar|jiohotstar|disney/, name: "JioHotstar", category: "Entertainment" },
  { match: /prime ?video|amazon ?prime|primevideo/, name: "Amazon Prime", category: "Entertainment" },
  { match: /sonyliv/, name: "SonyLIV", category: "Entertainment" },
  { match: /zee5/, name: "ZEE5", category: "Entertainment" },
  { match: /apple\.com|itunes|apple ?music|icloud/, name: "Apple", category: "Cloud & Apps" },
  { match: /google ?one|google ?storage|google ?play/, name: "Google One", category: "Cloud & Apps" },
  { match: /microsoft|office ?365|xbox/, name: "Microsoft 365", category: "Productivity" },
  { match: /openai|chatgpt/, name: "ChatGPT Plus", category: "Productivity" },
  { match: /anthropic|claude\.ai/, name: "Claude", category: "Productivity" },
  { match: /notion/, name: "Notion", category: "Productivity" },
  { match: /canva/, name: "Canva", category: "Productivity" },
  { match: /github/, name: "GitHub", category: "Developer" },
  { match: /vercel/, name: "Vercel", category: "Developer" },
  { match: /figma/, name: "Figma", category: "Productivity" },
  { match: /adobe/, name: "Adobe", category: "Productivity" },
  { match: /linkedin/, name: "LinkedIn Premium", category: "Productivity" },
  { match: /swiggy ?one/, name: "Swiggy One", category: "Food" },
  { match: /zomato ?gold|zomato ?pro/, name: "Zomato Gold", category: "Food" },
  { match: /cult\.?fit|cultfit|curefit/, name: "Cult.fit", category: "Fitness" },
  { match: /gym|fitness/, name: "Gym", category: "Fitness" },
  { match: /jio ?saavn/, name: "JioSaavn", category: "Music" },
  { match: /audible/, name: "Audible", category: "Entertainment" },
  { match: /duolingo/, name: "Duolingo", category: "Education" },
  { match: /coursera|udemy/, name: "Online courses", category: "Education" },
  { match: /airtel|jio ?(recharge|prepaid|postpaid)|vodafone|\bvi\b/, name: "Mobile plan", category: "Bills" },
];

/** Strip noise like UPI refs, card numbers and dates so the same merchant groups together. */
export function normalizeMerchant(description: string): string {
  return description
    .toLowerCase()
    .replace(/upi[\/\-:]?|pos[\/\-:]?|nach[\/\-:]?|ach[\/\-:]?|ecom[\/\-:]?|imps[\/\-:]?|neft[\/\-:]?/g, " ")
    .replace(/[0-9]{3,}/g, " ")
    .replace(/[*#@\/\\_|:\-]+/g, " ")
    .replace(/\b(pvt|ltd|private|limited|india|in|com|www|payment|autopay|mandate|ref|txn)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function identifyMerchant(description: string): { key: string; name: string; category: string; known: boolean } {
  const norm = normalizeMerchant(description);
  const compact = description.toLowerCase();
  for (const m of KNOWN_MERCHANTS) {
    if (m.match.test(compact) || m.match.test(norm)) {
      return { key: m.name.toLowerCase(), name: m.name, category: m.category, known: true };
    }
  }
  const words = norm.split(" ").filter(Boolean).slice(0, 3);
  const name = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || "Unknown";
  return { key: words.join(" ") || "unknown", name, category: "Other", known: false };
}
