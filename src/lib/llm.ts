// Shared by the API route (server) and the browser (local providers and settings).
// Keep this file free of browser-only or server-only imports.

export type ProviderId = "builtin" | "gemini" | "groq" | "openrouter" | "openai" | "ollama" | "lmstudio";

export type Provider = {
  id: ProviderId;
  label: string;
  baseUrl: string;
  model: string;
  /** Runs on this computer and is called straight from the browser. Never goes through our server. */
  local: boolean;
  /** Hosts a cloud provider may use. Anything else is refused by the route. */
  hosts: string[];
};

export const PROVIDERS: Record<ProviderId, Provider> = {
  builtin: { id: "builtin", label: "Built-in · free, limited", baseUrl: "", model: "", local: false, hosts: [] },
  gemini: {
    id: "gemini",
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-3.5-flash",
    local: false,
    hosts: ["generativelanguage.googleapis.com"],
  },
  groq: { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", local: false, hosts: ["api.groq.com"] },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4.1-mini",
    local: false,
    hosts: ["openrouter.ai"],
  },
  openai: { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini", local: false, hosts: ["api.openai.com"] },
  ollama: { id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b", local: true, hosts: [] },
  lmstudio: { id: "lmstudio", label: "LM Studio (local)", baseUrl: "http://localhost:1234/v1", model: "local-model", local: true, hosts: [] },
};

const CLOUD = Object.values(PROVIDERS).filter((p) => !p.local && p.hosts.length > 0);

export type LlmSettings = { provider: ProviderId; apiKey: string; model: string; baseUrl: string };
export const DEFAULT_SETTINGS: LlmSettings = { provider: "builtin", apiKey: "", model: "", baseUrl: "" };

export type ChatMsg = { role: "user" | "assistant"; content: string };

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

/** Cloud base URL: https, a known provider host, and the provider's own API path. */
export function checkCloudBaseUrl(raw: string): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, error: "The base URL isn't a valid address." };
  }
  if (u.protocol !== "https:") return { ok: false, error: "A cloud base URL must start with https://." };
  if (u.username || u.password || u.search || u.hash) return { ok: false, error: "The base URL can't contain a login, query or fragment." };
  const provider = CLOUD.find((p) => p.hosts.includes(u.hostname));
  if (!provider) return { ok: false, error: `Only these providers are allowed: ${CLOUD.map((p) => p.label).join(", ")}.` };
  const apiPath = new URL(provider.baseUrl).pathname.replace(/\/+$/, "");
  const path = u.pathname.replace(/\/+$/, "");
  if (!path.startsWith(apiPath)) return { ok: false, error: `${provider.label} uses the base URL ${provider.baseUrl}.` };
  return { ok: true, url: `https://${u.host}${path}` };
}

/** Local base URL: plain http or https, and only this computer. */
export function checkLocalBaseUrl(raw: string): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, error: "The base URL isn't a valid address." };
  }
  if (!["http:", "https:"].includes(u.protocol)) return { ok: false, error: "The base URL must start with http:// or https://." };
  if (!["localhost", "127.0.0.1"].includes(u.hostname)) return { ok: false, error: "A local model must be on localhost or 127.0.0.1." };
  return { ok: true, url: `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}` };
}

/** Same messages for the route and for local providers: one system message, history, format reminder. */
const FORMAT_REMINDER =
  "\n\n(Reply with OpenUI Lang only, following the system prompt: the first line is root = Canvas(...). No Markdown, no prose outside components.)";

export function buildMessages(system: string, context: unknown, history: ChatMsg[]) {
  const recent = history
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 12_000) }));
  if (recent.length) {
    const last = recent[recent.length - 1];
    last.content += FORMAT_REMINDER;
  }
  const merged = `${String(system ?? "").slice(0, 60_000)}\n\nCONTEXT:\n${JSON.stringify(context ?? {})}`;
  return [{ role: "system" as const, content: merged }, ...recent];
}

/** Reads an OpenAI-style SSE stream and yields the content deltas. */
export async function* streamSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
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
        if (delta) yield delta as string;
      } catch {
        /* keep-alives and partial JSON */
      }
    }
  }
}

export class LlmError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function* readPlainText(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    if (text) yield text;
  }
}

function cloudHeaders(s: LlmSettings): Record<string, string> {
  const p = PROVIDERS[s.provider];
  return {
    "Content-Type": "application/json",
    "X-LLM-Key": s.apiKey,
    "X-LLM-Base-URL": s.baseUrl || p.baseUrl,
    "X-LLM-Model": s.model || p.model,
  };
}

/** Streams the model's OpenUI Lang for one question, using whichever provider is active. */
export async function* streamReply(
  s: LlmSettings,
  args: { system: string; context: unknown; history: ChatMsg[] },
): AsyncGenerator<string> {
  const p = PROVIDERS[s.provider];
  if (p.local) {
    const check = checkLocalBaseUrl(s.baseUrl || p.baseUrl);
    if (!check.ok) throw new LlmError(check.error, 400);
    let res: Response;
    try {
      res = await fetch(`${check.url}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: s.model || p.model,
          stream: true,
          temperature: 0.3,
          max_tokens: 4000,
          messages: buildMessages(args.system, args.context, args.history),
        }),
      });
    } catch {
      throw new LlmError(`Couldn't reach ${p.label} at ${check.url}. Is it running? See the setup steps in the AI Model panel.`, 0);
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      throw new LlmError(`${p.label} answered ${res.status}. ${text.slice(0, 200)}`, res.status);
    }
    yield* streamSse(res.body);
    return;
  }

  const headers: Record<string, string> = s.provider === "builtin" ? { "Content-Type": "application/json" } : cloudHeaders(s);
  const res = await fetch("/api/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({ system: args.system, context: args.context, messages: args.history }),
  });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({}));
    throw new LlmError(j.error || `Request failed (${res.status})`, res.status);
  }
  yield* readPlainText(res.body);
}

/** Checks the provider works with the current draft settings. Returns a short success message or throws. */
export async function testConnection(s: LlmSettings): Promise<string> {
  const p = PROVIDERS[s.provider];
  if (p.local) {
    const check = checkLocalBaseUrl(s.baseUrl || p.baseUrl);
    if (!check.ok) throw new LlmError(check.error, 400);
    let res: Response;
    try {
      res = await fetch(`${check.url}/models`);
    } catch {
      throw new LlmError(`Couldn't reach ${p.label} at ${check.url}. Start it, then check the CORS / OLLAMA_ORIGINS setup below.`, 0);
    }
    if (!res.ok) throw new LlmError(`${p.label} answered ${res.status}. Check the CORS / OLLAMA_ORIGINS setup below.`, res.status);
    return `${p.label} is running and reachable.`;
  }
  const headers = s.provider === "builtin" ? { "Content-Type": "application/json" } : cloudHeaders(s);
  const res = await fetch("/api/chat", { method: "POST", headers, body: JSON.stringify({ test: true }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new LlmError(j.error || `Test failed (${res.status})`, res.status);
  return `Connected to ${p.label}.`;
}

const STORE_KEY = "subzero.llm";

export function loadSettings(): LlmSettings {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
    if (v && typeof v === "object" && v.provider in PROVIDERS) return { ...DEFAULT_SETTINGS, ...v };
  } catch {
    /* unavailable or corrupt: fall back to the built-in model */
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(s: LlmSettings) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this page only */
  }
}

export function describeSettings(s: LlmSettings): string {
  if (s.provider === "builtin") return PROVIDERS.builtin.label;
  const p = PROVIDERS[s.provider];
  return `${p.label} · ${s.model || p.model}`;
}
