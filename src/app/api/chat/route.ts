import { buildMessages, checkCloudBaseUrl, streamSse, type ChatMsg } from "@/lib/llm";

// Node runtime: the route has to reach any OpenAI-compatible provider, and it is the simpler default.
export const runtime = "nodejs";

const MODEL_RE = /^[A-Za-z0-9._:/-]{1,100}$/;

/**
 * Streams OpenUI Lang from an OpenAI-compatible chat API as plain text.
 *
 * Two ways to choose the model:
 * - Bring your own key: the browser sends X-LLM-Key, X-LLM-Base-URL and X-LLM-Model for this one
 *   request. The base URL must be https and on a known provider. The key is used for the upstream
 *   call and never logged or stored here.
 * - Otherwise the server's env vars are used (LLM_API_KEY is optional for local servers).
 */
export async function POST(req: Request) {
  let body: { system?: unknown; context?: unknown; messages?: ChatMsg[]; test?: boolean };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }

  let apiKey: string;
  let baseUrl: string;
  let model: string;
  const userKey = req.headers.get("x-llm-key")?.trim() ?? "";
  if (userKey) {
    if (userKey.length > 300) return Response.json({ error: "That API key looks too long." }, { status: 400 });
    const check = checkCloudBaseUrl(req.headers.get("x-llm-base-url") ?? "");
    if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
    const userModel = req.headers.get("x-llm-model")?.trim() ?? "";
    if (!MODEL_RE.test(userModel)) return Response.json({ error: "The model name looks wrong." }, { status: 400 });
    apiKey = userKey;
    baseUrl = check.url;
    model = userModel;
  } else {
    apiKey = process.env.LLM_API_KEY?.trim() ?? "";
    baseUrl = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
    model = process.env.LLM_MODEL || "gpt-4.1-mini";
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  if (body.test) {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({ model, stream: false, max_tokens: 8, messages: [{ role: "user", content: "Reply with the word ok." }] }),
      });
    } catch {
      return Response.json({ error: "Couldn't reach the model provider. Check the address and try again." }, { status: 502 });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return Response.json({ error: `Provider answered ${res.status}: ${text.slice(0, 200)}` }, { status: res.status === 429 ? 429 : 502 });
    }
    await res.text().catch(() => "");
    return Response.json({ ok: true, model });
  }

  const messages = buildMessages(String(body.system ?? ""), body.context, Array.isArray(body.messages) ? body.messages : []);

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model, stream: true, temperature: 0.3, max_tokens: 4000, messages }),
    });
  } catch {
    return Response.json({ error: "Couldn't reach the model provider. If you run a local model, start it and check its address." }, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => "");
    // 429 is passed through so the page can offer "use your own key" when the built-in quota is used up.
    const status = upstream.status === 429 ? 429 : 502;
    return Response.json({ error: `Model API error ${upstream.status}: ${text.slice(0, 300)}` }, { status });
  }

  const encoder = new TextEncoder();
  const upstreamBody = upstream.body;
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
