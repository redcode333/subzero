import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatementCsv, parseDate, splitCsvLine } from "../src/lib/csv.ts";
import { detectSubscriptions, summarize } from "../src/lib/detect.ts";
import { sampleCsv, sampleTransactions } from "../src/lib/sample.ts";
import { buildIcs } from "../src/lib/ics.ts";

test("parses common date formats", () => {
  assert.equal(parseDate("05/01/2026"), "2026-01-05");
  assert.equal(parseDate("2026-01-05"), "2026-01-05");
  assert.equal(parseDate("05-Jan-2026"), "2026-01-05");
  assert.equal(parseDate("5 Jan 2026"), "2026-01-05");
  assert.equal(parseDate("Jan 5, 2026"), "2026-01-05");
  assert.equal(parseDate("01/25/2026"), "2026-01-25");
});

test("splits quoted csv", () => {
  assert.deepEqual(splitCsvLine('a,"b, c",d'), ["a", "b, c", "d"]);
});

test("detects the sample subscriptions and ignores noise", () => {
  const subs = detectSubscriptions(sampleTransactions("2026-12-12"), "2026-12-12");
  const names = subs.map((s) => s.name).sort();
  assert.deepEqual(names, [
    "Amazon Prime", "ChatGPT Plus", "Cult.fit", "Google One", "JioHotstar", "Netflix",
    "Notion", "Spotify", "Swiggy One", "YouTube Premium",
  ].sort());
  const prime = subs.find((s) => s.name === "Amazon Prime")!;
  assert.equal(prime.cycle, "yearly");
  const hotstar = subs.find((s) => s.name === "JioHotstar")!;
  assert.equal(hotstar.cycle, "quarterly");
  const netflix = subs.find((s) => s.name === "Netflix")!;
  assert.deepEqual(netflix.priceChange, { from: 499, to: 649 });
  assert.ok(subs.every((s) => s.nextCharge >= "2026-12-12"));
  const sum = summarize(subs, "2026-12-12");
  assert.ok(sum.monthlyTotal > 5000);
  assert.ok(sum.dueSoon.length >= 1);
});

test("round trips through the sample csv", () => {
  const { transactions, warnings } = parseStatementCsv(sampleCsv());
  assert.equal(warnings.length, 0);
  assert.ok(detectSubscriptions(transactions).length >= 9);
});

test("signed amount column: negatives are debits", () => {
  const csv = [
    "Date,Description,Amount",
    "2026-09-03,NETFLIX.COM,-649",
    "2026-10-03,NETFLIX.COM,-649",
    "2026-11-03,NETFLIX.COM,-649",
    "2026-11-05,SALARY,85000",
  ].join("\n");
  const { transactions } = parseStatementCsv(csv);
  assert.equal(transactions.length, 3);
  const subs = detectSubscriptions(transactions, "2026-11-10");
  assert.equal(subs[0].name, "Netflix");
  assert.equal(subs[0].nextCharge, "2026-12-03");
});

test("ics has one event per sub", () => {
  const subs = detectSubscriptions(sampleTransactions("2026-12-12"), "2026-12-12");
  const ics = buildIcs(subs);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, subs.length);
});
