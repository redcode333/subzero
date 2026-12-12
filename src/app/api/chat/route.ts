// Node runtime: the route has to reach local servers (Ollama, LM Studio on localhost),
// which the edge runtime cannot do when the app is hosted, and it is the simpler default.
export const runtime = "nodejs";

type Msg = { role: "user" | "assistant" | "system"; content: string };

/**
 * Streams OpenUI Lang from any OpenAI-compatible chat API as plain text.
 * The client sends the system prompt (generated from the component library),
 * the user's data context, and recent messages.
 *
 * LLM_API_KEY is optional: local servers such as Ollama and LM Studio need none.
 */
export async function POST(req: Request) {
  const apiKey = process.env.LLM_API_KEY?.trim();
  const baseUrl = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.LLM_MODEL || "gpt-4.1-mini";

  let body: { system?: string; context?: unknown; messages?: Msg[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const system = String(body.system ?? "").slice(0, 60_000);
  const history = (body.messages ?? [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 12_000) }));

  // Some hosted models (Gemini via its OpenAI endpoint) ignore a system prompt that is split
  // across messages and answer in Markdown. Merge the instructions into one system message and
  // repeat the output format at the end of the last user turn.
  const context = `CONTEXT:\n${JSON.stringify(body.context ?? {})}`;
  const formatReminder =
    "\n\n(Reply with OpenUI Lang only, following the system prompt: the first line is root = Canvas(...). No Markdown, no prose outside components.)";
  const finalHistory = history.length
    ? [...history.slice(0, -1), { ...history[history.length - 1], content: history[history.length - 1].content + formatReminder }]
    : history;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        stream: true,
        temperature: 0.3,
        max_tokens: 4000,
        messages: [{ role: "system", content: `${system}\n\n${context}` }, ...finalHistory],
      }),
    });
  } catch {
    return Response.json(
      { error: `Couldn't reach the model at ${baseUrl}. If you run Ollama or LM Studio, start it and check LLM_BASE_URL.` },
      { status: 502 },
    );
  }

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => "");
    return Response.json({ error: `Model API error ${upstream.status}: ${text.slice(0, 300)}` }, { status: 502 });
  }

  // Convert the SSE stream into a plain text stream of content deltas.
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstream.body!.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
              if (delta) controller.enqueue(encoder.encode(delta));
            } catch {
              /* ignore keep-alives and partial JSON */
            }
          }
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
