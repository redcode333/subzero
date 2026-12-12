"use client";

import { useState } from "react";
import {
  DEFAULT_SETTINGS,
  PROVIDERS,
  checkCloudBaseUrl,
  checkLocalBaseUrl,
  describeSettings,
  testConnection,
  type LlmSettings,
  type ProviderId,
} from "@/lib/llm";

const ORDER: ProviderId[] = ["builtin", "gemini", "groq", "openrouter", "openai", "ollama", "lmstudio"];

export function AiModelCard({ settings, onOpen }: { settings: LlmSettings; onOpen: () => void }) {
  return (
    <div className="nb-card ai-card">
      <div className="sources-head">
        <strong>AI model</strong>
        <button className="link" onClick={onOpen}>Change</button>
      </div>
      <div className="ai-now">{describeSettings(settings)}</div>
    </div>
  );
}

function presetFor(id: ProviderId): LlmSettings {
  const p = PROVIDERS[id];
  if (id === "builtin") return DEFAULT_SETTINGS;
  return { provider: id, apiKey: "", model: p.model, baseUrl: p.baseUrl };
}

export function AiPanel({
  settings,
  onSave,
  onClose,
}: {
  settings: LlmSettings;
  onSave: (s: LlmSettings) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<LlmSettings>(settings);
  const [advanced, setAdvanced] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const p = PROVIDERS[draft.provider];
  const isBuiltin = draft.provider === "builtin";
  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-subzero-site";

  function pick(id: ProviderId) {
    setDraft(presetFor(id));
    setNote(null);
  }

  function validate(): string | null {
    if (isBuiltin) return null;
    if (!p.local && !draft.apiKey.trim()) return "Paste your API key first.";
    const check = p.local ? checkLocalBaseUrl(draft.baseUrl) : checkCloudBaseUrl(draft.baseUrl);
    return check.ok ? null : check.error;
  }

  function save() {
    const problem = validate();
    if (problem) return setNote({ ok: false, text: problem });
    onSave({
      provider: draft.provider,
      apiKey: p.local ? "" : draft.apiKey.trim(),
      model: draft.model.trim(),
      baseUrl: draft.baseUrl.trim(),
    });
    onClose();
  }

  async function test() {
    const problem = validate();
    if (problem) return setNote({ ok: false, text: problem });
    setTesting(true);
    setNote(null);
    try {
      setNote({ ok: true, text: await testConnection({ ...draft, apiKey: draft.apiKey.trim() }) });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Test failed." });
    } finally {
      setTesting(false);
    }
  }

  function removeKey() {
    onSave(DEFAULT_SETTINGS);
    onClose();
  }

  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-label="AI model settings" onClick={onClose}>
      <div className="nb-card ai-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sources-head">
          <strong>AI model</strong>
          <button className="link" onClick={onClose}>Close</button>
        </div>

        <label className="field">
          Provider
          <select value={draft.provider} onChange={(e) => pick(e.target.value as ProviderId)}>
            {ORDER.map((id) => (
              <option key={id} value={id}>{PROVIDERS[id].label}</option>
            ))}
          </select>
        </label>

        {isBuiltin && (
          <p className="muted small">
            The built-in model is free but limited, so it sometimes says it's busy. Pick your own provider to keep going.
          </p>
        )}

        {!isBuiltin && (
          <>
            {!p.local && (
              <label className="field">
                API key
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder="Paste your key"
                />
              </label>
            )}

            <label className="field">
              Model
              <input value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder={p.model} />
            </label>

            <button className="link" onClick={() => setAdvanced((v) => !v)}>
              {advanced ? "Hide advanced" : "Advanced: base URL"}
            </button>
            {advanced && (
              <label className="field">
                Base URL
                <input
                  value={draft.baseUrl}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  placeholder={p.baseUrl}
                  spellCheck={false}
                />
              </label>
            )}

            {!p.local && <p className="muted small">Your key is stored only in this browser.</p>}
            {p.local && (
              <div className="local-help">
                <p className="small">
                  <strong>Works only on the computer running the model.</strong> Your key isn't needed. Chrome may ask to allow local network access: click Allow.
                </p>
                {draft.provider === "ollama" && (
                  <>
                    <p className="small">Ollama must accept requests from this site. Run one command, then quit and reopen Ollama.</p>
                    <p className="small">Windows (PowerShell):</p>
                    <pre className="code-block">{`[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "${origin}", "User")`}</pre>
                    <p className="small">macOS (Terminal):</p>
                    <pre className="code-block">{`launchctl setenv OLLAMA_ORIGINS "${origin}"`}</pre>
                    <p className="small">Linux:</p>
                    <pre className="code-block">{`sudo systemctl edit ollama.service\n# add under [Service]:\nEnvironment="OLLAMA_ORIGINS=${origin}"\nsudo systemctl restart ollama`}</pre>
                    <p className="small">Use a model you have pulled, for example <code>ollama pull qwen2.5:7b</code>.</p>
                  </>
                )}
                {draft.provider === "lmstudio" && (
                  <p className="small">
                    In LM Studio, open the Developer tab, turn on CORS in the server settings, and start the local server on port 1234. Put the loaded model's name in Model.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {note && <p className={`note ${note.ok ? "ok" : "bad"}`} role="status">{note.text}</p>}

        <div className="ai-actions">
          {!isBuiltin && (
            <button className="nb-btn sm" onClick={test} disabled={testing}>
              {testing ? "Testing…" : "Test connection"}
            </button>
          )}
          <button className="nb-btn sm yellow" onClick={save}>Save</button>
          {draft.provider !== "builtin" && (
            <button className="nb-btn sm" onClick={removeKey}>Remove key</button>
          )}
        </div>
      </div>
    </div>
  );
}
