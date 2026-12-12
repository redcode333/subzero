import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSubscriptions, summarize } from "../src/lib/detect.ts";
import { sampleTransactions } from "../src/lib/sample.ts";
import { fingerprint, quickKindFor, quickScreen, storeAnswer, cachedAnswer, STARTERS } from "../src/lib/quick.ts";

const subs = detectSubscriptions(sampleTransactions());
const summary = summarize(subs);
const ids = new Set(subs.map((s) => s.id));

/** Every defined name except root must be referenced by another line (the language's own rule). */
function everyDefinedNameIsUsed(program: string): boolean {
  const lines = program.split("\n").filter(Boolean);
  const defined = lines.map((l) => l.split(" = ")[0]).filter((n) => n !== "root");
  return defined.every((name) => lines.some((l) => l.split(" = ").slice(1).join(" = ").includes(name)));
}

test("every quick screen is a complete program that uses every block it defines", () => {
  for (const kind of ["overview", "renews", "cut", "remind", "prices"] as const) {
    const program = quickScreen(kind, subs, summary);
    assert.match(program, /^root = Canvas\(/m, `${kind} starts with root = Canvas`);
    assert.equal(everyDefinedNameIsUsed(program), true, `${kind}: no unreferenced names`);
  }
});

test("quick screens use only real subscription ids", () => {
  // Ids are lowercase with dashes. UI text always has a capital or a space, so every id-shaped literal must be a real id.
  for (const kind of ["overview", "renews", "cut", "remind", "prices"] as const) {
    const program = quickScreen(kind, subs, summary);
    for (const m of program.match(/"[^"\s]+"/g) ?? []) {
      const raw = m.slice(1, -1);
      const tone = ["good", "warn", "bad", "info", "neutral"].includes(raw); // component enum values, not ids
      const number = /^\d+$/.test(raw); // stat values such as "10"
      if (/^[a-z0-9-]+$/.test(raw) && !tone && !number) assert.ok(ids.has(raw), `unknown id "${raw}" in ${kind}`);
    }
  }
});

test("the overview carries the computed amounts, never a model's guess", () => {
  const program = quickScreen("overview", subs, summary);
  assert.match(program, /value: "₹[\d,]+"/);
  assert.ok(program.includes(`"${"₹" + Math.round(summary.monthlyTotal).toLocaleString("en-IN")}"`), "monthly total from the summary");
});

test("starter questions map to their screens; other questions have none", () => {
  assert.equal(quickKindFor(STARTERS[0]), "overview");
  assert.equal(quickKindFor(STARTERS[1]), "renews");
  assert.equal(quickKindFor(STARTERS[2]), "cut");
  assert.equal(quickKindFor(STARTERS[3]), "remind");
  assert.equal(quickKindFor(STARTERS[4]), "prices");
  assert.equal(quickKindFor("How do I cancel Netflix?"), null);
});

test("empty data still gives a valid screen with a message", () => {
  const none = summarize([]);
  for (const kind of ["renews", "remind", "prices"] as const) {
    const program = quickScreen(kind, [], none);
    assert.match(program, /Message\(/, `${kind} explains there is nothing to show`);
    assert.equal(everyDefinedNameIsUsed(program), true);
  }
});

test("fingerprint changes with the data and not otherwise; cache returns what was stored", () => {
  assert.equal(fingerprint({ a: 1 }), fingerprint({ a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
  storeAnswer("k1", "root = Canvas(...)");
  assert.equal(cachedAnswer("k1"), "root = Canvas(...)");
  storeAnswer("empty", "   ");
  assert.equal(cachedAnswer("empty"), undefined, "blank answers are not cached");
});
