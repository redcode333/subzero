import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMessages, checkCloudBaseUrl, checkLocalBaseUrl } from "../src/lib/llm.ts";

test("cloud base URLs must be https, a known provider host, and that provider's API path", () => {
  assert.equal(checkCloudBaseUrl("https://api.groq.com/openai/v1").ok, true);
  assert.equal(checkCloudBaseUrl("https://generativelanguage.googleapis.com/v1beta/openai").ok, true);
  assert.equal(checkCloudBaseUrl("http://api.groq.com/openai/v1").ok, false, "plain http refused");
  assert.equal(checkCloudBaseUrl("https://evil.example.com/v1").ok, false, "unknown host refused");
  assert.equal(checkCloudBaseUrl("https://api.openai.com/other").ok, false, "wrong path on a known host refused");
  assert.equal(checkCloudBaseUrl("https://user:pass@api.openai.com/v1").ok, false, "credentials refused");
  assert.equal(checkCloudBaseUrl("https://api.openai.com/v1?x=1").ok, false, "query refused");
  assert.equal(checkCloudBaseUrl("not a url").ok, false);
});

test("local base URLs are only this computer", () => {
  assert.equal(checkLocalBaseUrl("http://localhost:11434/v1").ok, true);
  assert.equal(checkLocalBaseUrl("http://127.0.0.1:1234/v1").ok, true);
  assert.equal(checkLocalBaseUrl("http://192.168.1.5:11434/v1").ok, false, "LAN host refused");
  assert.equal(checkLocalBaseUrl("https://evil.example.com/v1").ok, false, "remote host refused");
  assert.equal(checkLocalBaseUrl("ftp://localhost/v1").ok, false, "non-http scheme refused");
});

test("buildMessages merges system and context, keeps the last 8 turns, and adds the format reminder once", () => {
  const history = Array.from({ length: 10 }, (_, i) => ({
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `turn ${i}`,
  }));
  const msgs = buildMessages("SYSTEM", { subscriptions: [{ id: "netflix" }] }, history);

  assert.equal(msgs[0].role, "system");
  assert.match(msgs[0].content, /^SYSTEM\n\nCONTEXT:\n\{"subscriptions":\[\{"id":"netflix"\}\]\}$/);
  assert.equal(msgs.length, 1 + 8, "one system message plus the last 8 turns");
  assert.equal(msgs[1].content, "turn 2", "oldest turns dropped");

  const last = msgs[msgs.length - 1];
  assert.match(last.content, /Reply with OpenUI Lang only/);
  assert.equal(msgs.slice(1, -1).some((m) => /Reply with OpenUI Lang only/.test(m.content)), false, "reminder only on the last turn");
});

test("buildMessages drops roles it does not know and non-string content", () => {
  const msgs = buildMessages("S", {}, [
    { role: "system" as "user", content: "injected" },
    { role: "user", content: 42 as unknown as string },
    { role: "user", content: "hi" },
  ]);
  assert.equal(msgs.length, 2);
  assert.match(msgs[1].content, /^hi/);
});
