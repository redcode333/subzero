"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { StoreProvider, fmtMoney, useStore } from "@/components/store";
import { AiModelCard, AiPanel } from "@/components/ai-settings";
import { library, systemPrompt } from "@/lib/library";
import { buildContext } from "@/lib/context.ts";
import { parseStatementCsv } from "@/lib/csv.ts";
import { sampleTransactions } from "@/lib/sample.ts";
import { DEFAULT_SETTINGS, LlmError, loadSettings, saveSettings, streamReply, type ChatMsg, type LlmSettings } from "@/lib/llm";
import { cachedAnswer, fingerprint, quickKindFor, quickScreen, STARTERS, storeAnswer } from "@/lib/quick";
import { calendarLinked, connectCalendar, googleEnabled, reminderKey, scanGmail } from "@/lib/google";

export default function AppPage() {
  return (
    <StoreProvider>
      <Workspace />
    </StoreProvider>
  );
}

function Workspace() {
  const store = useStore();
  const { subs, summary, statuses, reminders, addTransactions, setAsk, toast, notify, sources, currency } = store;
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [calConnected, setCalConnected] = useState(false);
  const [llm, setLlm] = useState<LlmSettings>(DEFAULT_SETTINGS);
  const [panelOpen, setPanelOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [quick, setQuick] = useState(false);
  const lastQuestion = useRef("");
  useEffect(() => {
    setCalConnected(calendarLinked());
    setLlm(loadSettings());
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ messages, subs, summary, statuses, reminders, streaming, llm });
  latest.current = { messages, subs, summary, statuses, reminders, streaming, llm };

  const ask = useCallback(async (question: string) => {
    const q = question.trim();
    if (!q || latest.current.streaming) return;
    setError(null);
    setAiBusy(false);
    setQuick(false);
    setInput("");
    lastQuestion.current = q;
    const { subs, summary, statuses, reminders, llm } = latest.current;
    const remindedIds = subs.filter((s) => reminders[reminderKey(s)]).map((s) => s.id);
    const history: ChatMsg[] = [...latest.current.messages, { role: "user", content: q }];
    const idx = history.length;
    const context = buildContext(subs, summary, statuses, remindedIds);
    const cacheKey = `${q}|${fingerprint(context)}`;

    // Same question, same data: reuse the answer and spend no quota.
    const hit = cachedAnswer(cacheKey);
    if (hit) {
      setMessages([...history, { role: "assistant", content: hit }]);
      setActive(idx);
      return;
    }

    setMessages([...history, { role: "assistant", content: "" }]);
    setActive(idx);
    setStreaming(true);
    let text = "";
    try {
      for await (const delta of streamReply(llm, { system: systemPrompt, context, history })) {
        text += delta;
        setMessages((m) => {
          const copy = m.slice();
          copy[idx] = { role: "assistant", content: text };
          return copy;
        });
      }
      storeAnswer(cacheKey, text);
    } catch (e) {
      const builtin = llm.provider === "builtin";
      const busyNow = builtin && e instanceof LlmError && (e.status === 503 || e.status === 429);
      // Offline, or the request never reached the server: nothing to wait for, show the quick view.
      const unreachable = !(e instanceof LlmError) || (typeof navigator !== "undefined" && navigator.onLine === false);
      if (busyNow || unreachable) {
        const kind = quickKindFor(q);
        setMessages([...history, { role: "assistant", content: quickScreen(kind ?? "overview", subs, summary) }]);
        setActive(idx);
        if (kind) setQuick(true);
        else setAiBusy(true);
      } else {
        setMessages((m) => m.slice(0, idx));
        setActive(null);
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    } finally {
      setStreaming(false);
    }
  }, []);

  useEffect(() => setAsk((q) => void ask(q)), [ask, setAsk]);

  // First time data arrives, build the overview automatically.
  const autoAsked = useRef(false);
  useEffect(() => {
    if (subs.length && !autoAsked.current && messages.length === 0) {
      autoAsked.current = true;
      void ask(STARTERS[0]);
    }
  }, [subs.length, messages.length, ask]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  const saveLlm = (next: LlmSettings) => {
    setLlm(next);
    saveSettings(next);
    notify(next.provider === "builtin" ? "Using the built-in model." : `Using ${next.model || "your model"} from now on.`);
  };

  const onFile = async (file: File) => {
    const text = await file.text();
    const { transactions, warnings } = parseStatementCsv(text);
    if (!transactions.length) {
      setError(warnings[0] ?? "No transactions found in that file.");
      return;
    }
    addTransactions(transactions, `CSV: ${file.name}`);
    notify(`Read ${transactions.length} payments from ${file.name}.${warnings.length ? " " + warnings.join(" ") : ""}`);
  };

  const onGmail = async () => {
    setBusy("Scanning Gmail…");
    setError(null);
    try {
      const txns = await scanGmail((d, t) => setBusy(`Reading receipts ${d}/${t}…`));
      if (!txns.length) notify("No payment receipts found in Gmail.");
      else {
        addTransactions(txns, "Gmail receipts");
        notify(`Found ${txns.length} receipts in Gmail.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gmail scan failed.");
    } finally {
      setBusy(null);
    }
  };

  const onCalendar = async () => {
    try {
      await connectCalendar();
      setCalConnected(calendarLinked());
      notify("Google Calendar connected. Reminders will go straight there.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't connect Calendar.");
    }
  };

  const activeMsg = active !== null ? messages[active] : null;
  const hasData = subs.length > 0;

  return (
    <div className="ws">
      <aside className="ws-side">
        <div className="ws-brand">
          <Link href="/" className="logo">
            Sub<span>Zero</span>
          </Link>
          {hasData && (
            <span className="ws-total" title="Monthly total">
              {fmtMoney(Math.round(summary.monthlyTotal), currency)}/mo
            </span>
          )}
        </div>

        <div className="nb-card sources">
          <div className="sources-head">
            <strong>Data</strong>
            {sources.length > 0 && (
              <button className="link" onClick={() => { store.clearData(); setMessages([]); setActive(null); autoAsked.current = false; }}>
                Clear
              </button>
            )}
          </div>
          {sources.length > 0 && (
            <ul className="src-list">
              {sources.map((s) => (
                <li key={s}>✓ {s}</li>
              ))}
            </ul>
          )}
          <div className="src-btns">
            <button className="nb-btn sm" onClick={() => fileRef.current?.click()}>Upload CSV</button>
            {googleEnabled() && (
              <button className="nb-btn sm blue" onClick={onGmail} disabled={!!busy}>
                Scan Gmail
              </button>
            )}
            {!sources.length && (
              <button className="nb-btn sm yellow" onClick={() => addTransactions(sampleTransactions(), "Sample data")}>
                Try sample
              </button>
            )}
          </div>
          {googleEnabled() && hasData && (
            <button className={`nb-btn sm full ${calConnected ? "on-green" : ""}`} onClick={onCalendar} disabled={calConnected}>
              {calConnected ? "Google Calendar connected ✓" : "Connect Google Calendar"}
            </button>
          )}
          {busy && <div className="busy">{busy}</div>}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = "";
            }}
          />
        </div>

        <AiModelCard settings={llm} onOpen={() => setPanelOpen(true)} />

        <div className="log" ref={logRef}>
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="bubble user">{m.content}</div>
            ) : (
              <button key={i} className={`bubble view ${active === i ? "active" : ""}`} onClick={() => setActive(i)}>
                {streaming && i === messages.length - 1 ? "Building screen…" : `Screen ${Math.ceil(i / 2)} ↗`}
              </button>
            ),
          )}
          {hasData && messages.length <= 2 && !streaming && (
            <div className="starters">
              {STARTERS.slice(1).map((s) => (
                <button key={s} className="chip" onClick={() => void ask(s)}>{s}</button>
              ))}
            </div>
          )}
        </div>

        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={hasData ? "Ask about your subscriptions…" : "Load data first"}
            disabled={!hasData || streaming}
          />
          <button className="nb-btn yellow" disabled={!hasData || streaming || !input.trim()}>
            {streaming ? "…" : "Go"}
          </button>
        </form>
      </aside>

      <main className="ws-main">
        {error && (
          <div className="nb-card insight tone-bad err">
            <div className="insight-icon">✕</div>
            <div>
              <strong>Something went wrong</strong>
              <p>{error}</p>
            </div>
            <button className="link" onClick={() => setError(null)}>Dismiss</button>
          </div>
        )}

        {quick && (
          <div className="nb-card insight tone-info quick-banner" role="status">
            <div className="insight-icon">i</div>
            <div>
              <strong>AI is busy, showing a quick view</strong>
              <p>These numbers are computed on your device. Retry for a fresh AI answer.</p>
              <div className="busy-actions">
                <button className="nb-btn sm" onClick={() => void ask(lastQuestion.current)}>Retry</button>
              </div>
            </div>
          </div>
        )}

        {aiBusy && (
          <div className="nb-card insight tone-warn busy-card" role="alert">
            <div className="insight-icon">!</div>
            <div>
              <strong>The free AI is busy</strong>
              <p>It has hit its free limit for now. Use your own key for an instant answer, or try again in a bit.</p>
              <div className="busy-actions">
                <button className="nb-btn sm yellow" onClick={() => setPanelOpen(true)}>Use your own key</button>
                <button className="nb-btn sm" onClick={() => void ask(lastQuestion.current)}>Retry</button>
              </div>
            </div>
          </div>
        )}

        {!hasData ? (
          <Onboarding onUpload={() => fileRef.current?.click()} onGmail={onGmail} onSample={() => addTransactions(sampleTransactions(), "Sample data")} />
        ) : activeMsg && activeMsg.content ? (
          <div className="render-wrap">
            <Renderer
              response={activeMsg.content}
              library={library}
              isStreaming={streaming && active === messages.length - 1}
              onError={(errs) => console.warn("OpenUI parse issues", errs)}
            />
          </div>
        ) : (
          <div className="building">
            <div className="spinner" />
            <p>Building your screen…</p>
          </div>
        )}
      </main>

      {panelOpen && <AiPanel settings={llm} onSave={saveLlm} onClose={() => setPanelOpen(false)} />}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Onboarding({ onUpload, onGmail, onSample }: { onUpload: () => void; onGmail: () => void; onSample: () => void }) {
  return (
    <div className="onboard">
      <h1>
        Where is your money <mark>leaking?</mark>
      </h1>
      <p>Add your payments once. SubZero finds every recurring charge and builds a screen you can act on.</p>
      <div className="onboard-grid">
        <button className="nb-card pick" onClick={onUpload}>
          <span className="pick-ico c1">⇪</span>
          <strong>Upload a statement</strong>
          <span>CSV from your bank or card. Stays in your browser.</span>
        </button>
        <button className="nb-card pick" onClick={onGmail} disabled={!googleEnabled()}>
          <span className="pick-ico c3">✉</span>
          <strong>Scan Gmail receipts</strong>
          <span>{googleEnabled() ? "Read-only. Only receipt amounts are kept." : "Add a Google client ID to enable."}</span>
        </button>
        <button className="nb-card pick" onClick={onSample}>
          <span className="pick-ico c2">★</span>
          <strong>Try sample data</strong>
          <span>See it work with a fake 13-month statement.</span>
        </button>
      </div>
      <p className="muted">
        Need a file to test uploads? <a className="link" href="/sample-statement.csv" download>Download a sample CSV</a>
      </p>
    </div>
  );
}
