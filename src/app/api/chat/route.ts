import { buildMessages, checkCloudBaseUrl, streamSse, type ChatMsg } from "@/lib/llm";

// Node runtime: the route has to reach any OpenAI-compatible provider, and it is the simpler default.
export const runtime = "nodejs";

const MODEL_RE = /^[A-Za-z0-9._:/-]{1,100}$/;

type Option = { baseUrl: string; apiKey: string; model: string; label: string };

/**
 * The server's own models, in the order to try them:
 * - LLM_MODEL may list several models, comma-separated, all on LLM_BASE_URL / LLM_API_KEY.
 * - Then LLM_FALLBACK_MODEL (comma-separated) on LLM_FALLBACK_BASE_URL / LLM_FALLBACK_API_KEY, if set.
 */
function serverOptions(): Option[] {
  const splitModels = (v: string | undefined) => (v ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const options: Option[] = [];
  const primaryBase = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const primaryKey = process.env.LLM_API_KEY?.trim() ?? "";
  const primaryModels = splitModels(process.env.LLM_MODEL);
  for (const model of primaryModels.length ? primaryModels : ["gpt-4.1-mini"]) {
    options.push({ baseUrl: primaryBase, apiKey: primaryKey, model, label: "primary" });
  }
  const fallbackBase = process.env.LLM_FALLBACK_BASE_URL?.trim();
  if (fallbackBase) {
    const fallbackKey = process.env.LLM_FALLBACK_API_KEY?.trim() ?? "";
    for (const model of splitModels(process.env.LLM_FALLBACK_MODEL)) {
      options.push({ baseUrl: fallbackBase.replace(/\/+$/, ""), apiKey: fallbackKey, model, label: "fallback" });
    }
  }
  return options;
}

async function callModel(opt: Option, body: unknown, stream: boolean): Promise<Response | null> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opt.apiKey) headers.Authorization = `Bearer ${opt.apiKey}`;
  try {
    return await fetch(`${opt.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model: opt.model, stream, temperature: 0.3, max_tokens: stream ? 4000 : 8, ...(body as object) }),
    });
  } catch {
    return null;
  }
}

/**
 * Streams OpenUI Lang from an OpenAI-compatible chat API as plain text.
 *
 * Two ways to choose the model:
 * - Bring your own key: the browser sends X-LLM-Key, X-LLM-Base-URL and X-LLM-Model for this one
 *   request. The base URL must be https and on a known provider. The key is used for the upstream
 *   call and never logged or stored here. No fallback is used for this request.
 * - Otherwise the server's own options (see serverOptions) are tried in order. Any failure moves on
 *   to the next option. If every option fails the route answers 503 with busy: true, and the page
 *   shows the quick view instead.
 */
export async function POST(req: Request) {
  let body: { system?: unknown; context?: unknown; messages?: ChatMsg[]; test?: boolean };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }

  let options: Option[];
  const userKey = req.headers.get("x-llm-key")?.trim() ?? "";
  if (userKey) {
    if (userKey.length > 300) return Response.json({ error: "That API key looks too long." }, { status: 400 });
    const check = checkCloudBaseUrl(req.headers.get("x-llm-base-url") ?? "");
    if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
    const userModel = req.headers.get("x-llm-model")?.trim() ?? "";
    if (!MODEL_RE.test(userModel)) return Response.json({ error: "The model name looks wrong." }, { status: 400 });
    options = [{ baseUrl: check.url, apiKey: userKey, model: userModel, label: "user" }];
  } else {
    options = serverOptions();
  }

  if (body.test) {
    const opt = options[0];
    const res = await callModel(opt, { messages: [{ role: "user", content: "Reply with the word ok." }] }, false);
    if (!res) return Response.json({ error: "Couldn't reach the model provider. Check the address and try again." }, { status: 502 });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return Response.json({ error: `Provider answered ${res.status}: ${text.slice(0, 200)}` }, { status: res.status === 429 ? 429 : 502 });
    }
    await res.text().catch(() => "");
    return Response.json({ ok: true, model: opt.model });
  }

  const messages = buildMessages(String(body.system ?? ""), body.context, Array.isArray(body.messages) ? body.messages : []);

  let upstream: Response | null = null;
  let lastStatus = 0;
  let lastText = "";
  for (const opt of options) {
    const res = await callModel(opt, { messages }, true);
    if (res && res.ok && res.body) {
      upstream = res;
      break;
    }
    lastStatus = res ? res.status : 0;
    lastText = res ? await res.text().catch(() => "") : "";
    console.warn(`[chat] ${opt.label} model ${opt.model} failed (${lastStatus || "network"}); trying next option`);
  }

  if (!upstream) {
    if (userKey) {
      return Response.json(
        { error: `Model API error ${lastStatus || "network"}: ${lastText.slice(0, 300)}` },
        { status: lastStatus === 429 ? 429 : 502 },
      );
    }
    return Response.json({ error: "The free AI is busy.", busy: true }, { status: 503 });
  }

  const encoder = new TextEncoder();
  const upstreamBody = upstream.body!;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const delta of streamSse(upstreamBody)) controller.enqueue(encoder.encode(delta));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
