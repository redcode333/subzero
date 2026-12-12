"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { detectSubscriptions, summarize, type Summary } from "@/lib/detect.ts";
import { buildIcs } from "@/lib/ics.ts";
import { addCalendarReminder, calendarLinked, calendarReminderExists, googleEnabled, hasCalendarToken, reminderKey } from "@/lib/google";
import type { SubStatus, Subscription, Transaction } from "@/lib/types.ts";

export type ReminderState = "ics" | "google" | "exists";

interface Store {
  currency: string;
  transactions: Transaction[];
  subs: Subscription[];
  byId: Record<string, Subscription>;
  summary: Summary;
  statuses: Record<string, SubStatus>;
  reminders: Record<string, ReminderState>;
  sources: string[];
  addTransactions: (txns: Transaction[], source: string) => void;
  clearData: () => void;
  setStatus: (id: string, status: SubStatus) => void;
  /** Add reminders. Uses Google Calendar when connected, otherwise downloads one .ics file. */
  remind: (ids: string[], via?: "google" | "ics") => Promise<{ added: number; skipped: number }>;
  /** Ask Google Calendar whether reminders already exist (only if the user connected it). */
  checkReminders: (ids: string[]) => Promise<void>;
  ask: (question: string) => void;
  setAsk: (fn: (q: string) => void) => void;
  toast: string | null;
  notify: (msg: string) => void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be inside <StoreProvider>");
  return s;
}

const LS = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage can be unavailable; state still works in memory */
    }
  },
};

export function fmtMoney(n: number, currency = "₹") {
  return `${currency}${n.toLocaleString("en-IN", { maximumFractionDigits: n % 1 ? 2 : 0 })}`;
}

export function fmtDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function daysUntil(iso: string) {
  const today = new Date().toISOString().slice(0, 10);
  return Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const currency = "₹";
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Record<string, SubStatus>>({});
  const [reminders, setReminders] = useState<Record<string, ReminderState>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [askFn, setAskFn] = useState<{ fn: (q: string) => void }>({ fn: () => {} });

  // Restore from this browser. Only derived numbers are kept, never email content.
  useEffect(() => {
    setTransactions(LS.get("subzero.txns", []));
    setSources(LS.get("subzero.sources", []));
    setStatuses(LS.get("subzero.statuses", {}));
    setReminders(LS.get("subzero.reminders", {}));
  }, []);

  const subs = useMemo(() => detectSubscriptions(transactions), [transactions]);
  const byId = useMemo(() => Object.fromEntries(subs.map((s) => [s.id, s])), [subs]);
  const summary = useMemo(() => summarize(subs), [subs]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3200);
  }, []);

  const addTransactions = useCallback((txns: Transaction[], source: string) => {
    setTransactions((prev) => {
      // Replace earlier data from the same source (re-upload / re-scan), keep the others.
      const kind = txns[0]?.source;
      const next = [...prev.filter((t) => t.source !== kind), ...txns];
      LS.set("subzero.txns", next);
      return next;
    });
    setSources((prev) => {
      const next = Array.from(new Set([...prev, source]));
      LS.set("subzero.sources", next);
      return next;
    });
  }, []);

  const clearData = useCallback(() => {
    setTransactions([]);
    setSources([]);
    setStatuses({});
    setReminders({});
    ["subzero.txns", "subzero.sources", "subzero.statuses", "subzero.reminders"].forEach((k) => localStorage.removeItem(k));
  }, []);

  const setStatus = useCallback((id: string, status: SubStatus) => {
    setStatuses((prev) => {
      const next = { ...prev, [id]: status };
      LS.set("subzero.statuses", next);
      return next;
    });
  }, []);

  const saveReminders = useCallback((patch: Record<string, ReminderState>) => {
    setReminders((prev) => {
      const next = { ...prev, ...patch };
      LS.set("subzero.reminders", next);
      return next;
    });
  }, []);

  const remind = useCallback(
    async (ids: string[], via?: "google" | "ics") => {
      const targets = ids.map((id) => byId[id]).filter(Boolean);
      const useGoogle = via ? via === "google" : googleEnabled() && calendarLinked();
      // Google: always ask Calendar, so a repeat add reports "already in your calendar".
      // .ics: nothing to ask, so skip what this browser already reminded.
      const fresh = useGoogle ? targets : targets.filter((s) => !reminders[reminderKey(s)]);
      const skipped = targets.length - fresh.length;
      if (!fresh.length) {
        notify("Those reminders are already set.");
        return { added: 0, skipped };
      }
      const patch: Record<string, ReminderState> = {};
      let added = 0;
      try {
        if (useGoogle) {
          for (const s of fresh) {
            const r = await addCalendarReminder(s, currency);
            patch[reminderKey(s)] = r === "exists" ? "exists" : "google";
            if (r === "added") added++;
          }
          const existed = fresh.length - added;
          notify(
            added
              ? `Added ${added} reminder${added === 1 ? "" : "s"} to Google Calendar${existed ? `, ${existed} already in your calendar` : ""}.`
              : "Already in your Google Calendar. Nothing new added.",
          );
        } else {
          const blob = new Blob([buildIcs(fresh, currency)], { type: "text/calendar" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = fresh.length === 1 ? `${fresh[0].id}-reminder.ics` : "subzero-reminders.ics";
          a.click();
          URL.revokeObjectURL(a.href);
          fresh.forEach((s) => (patch[reminderKey(s)] = "ics"));
          added = fresh.length;
          notify(`Downloaded ${added} reminder${added === 1 ? "" : "s"}. Open the file to add ${added === 1 ? "it" : "them"} to your calendar.`);
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : "Couldn't add reminders.");
      }
      saveReminders(patch);
      return { added, skipped: skipped + (fresh.length - added) };
    },
    [byId, reminders, currency, notify, saveReminders],
  );

  const checkReminders = useCallback(
    async (ids: string[]) => {
      if (!googleEnabled() || !hasCalendarToken()) return;
      const patch: Record<string, ReminderState> = {};
      await Promise.all(
        ids.map(async (id) => {
          const s = byId[id];
          if (!s || reminders[reminderKey(s)]) return;
          if (await calendarReminderExists(s).catch(() => false)) patch[reminderKey(s)] = "exists";
        }),
      );
      if (Object.keys(patch).length) saveReminders(patch);
    },
    [byId, reminders, saveReminders],
  );

  const value: Store = {
    currency,
    transactions,
    subs,
    byId,
    summary,
    statuses,
    reminders,
    sources,
    addTransactions,
    clearData,
    setStatus,
    remind,
    checkReminders,
    ask: askFn.fn,
    setAsk: useCallback((fn: (q: string) => void) => setAskFn({ fn }), []),
    toast,
    notify,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
