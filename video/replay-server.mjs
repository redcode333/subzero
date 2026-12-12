// Replays the recorded model answers (video/responses) as an OpenAI-compatible stream.
// Used only while filming. The answers are the real model output, saved once and not edited.
import http from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const index = JSON.parse(readFileSync(join(here, "responses", "index.json"), "utf8")); // name -> question
const byQuestion = Object.fromEntries(Object.entries(index).map(([name, q]) => [q, name]));
const PORT = Number(process.env.PORT || 11600);
const CHUNK_DELAY_MS = 45;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

http
  .createServer((req, res) => {
    if (req.method === "OPTIONS") return void res.writeHead(204, CORS).end();
    if (req.url === "/v1/models") {
      res.writeHead(200, { ...CORS, "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ object: "list", data: [{ id: "replay", object: "model" }] }));
    }
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404, CORS).end();
      const body = JSON.parse(raw || "{}");
      const lastUser = [...(body.messages ?? [])].reverse().find((m) => m.role === "user")?.content ?? "";
      const name = Object.keys(byQuestion).find((q) => lastUser.includes(q));
      if (!name) {
        console.warn("no recorded answer for:", lastUser.slice(0, 80));
        return void res.writeHead(500, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify({ error: "no recording" }));
      }
      const text = readFileSync(join(here, "responses", `${byQuestion[name]}.txt`), "utf8");
      res.writeHead(200, { ...CORS, "Content-Type": "text/event-stream" });
      for (const ch of text.match(/[\s\S]{1,40}/g) ?? []) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: ch } }] })}\n\n`);
        await sleep(CHUNK_DELAY_MS);
      }
      res.write("data: [DONE]\n\n");
      res.end();
      console.log("replayed", byQuestion[name]);
    });
  })
  .listen(PORT, () => console.log(`replay on ${PORT}`));
