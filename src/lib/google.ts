"use client";

import type { Subscription, Transaction } from "./types";

/**
 * Browser-only Google integration using Google Identity Services (token model).
 * No server secret is needed, and emails never leave the browser: we read receipt
 * snippets, pull out merchant/amount/date, and keep only those numbers.
 */

const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const CAL_SCOPE = "https://www.googleapis.com/auth/calendar.events";

export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
export const googleEnabled = () => Boolean(GOOGLE_CLIENT_ID);

type TokenResponse = { access_token?: string; expires_in?: number; error?: string; error_description?: string };
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }): { requestAccessToken(o?: { prompt?: string }): void };
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error("Couldn't load Google sign-in."));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

const tokens = new Map<string, { token: string; expires: number }>();

async function getToken(scope: string): Promise<string> {
  const cached = tokens.get(scope);
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  if (!GOOGLE_CLIENT_ID) throw new Error("Google sign-in isn't configured (NEXT_PUBLIC_GOOGLE_CLIENT_ID).");
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || "Sign-in was cancelled."));
        tokens.set(scope, { token: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 });
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(e.message || "Sign-in was cancelled.")),
    });
    client.requestAccessToken();
  });
}

export const hasCalendarToken = () => (tokens.get(CAL_SCOPE)?.expires ?? 0) > Date.now() + 60_000;

async function gfetch<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google API ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

/* ---------------------------------- Gmail ---------------------------------- */

const RECEIPT_QUERY = [
  "newer_than:400d",
  "-in:spam",
  "(",
  'subject:(receipt OR invoice OR renewal OR renewed OR subscription OR membership OR "payment successful" OR "payment received" OR autopay OR mandate OR "your plan")',
  "OR from:(netflix OR spotify OR youtube OR hotstar OR primevideo OR apple OR openai OR notion OR canva OR swiggy OR zomato OR cult OR google OR microsoft OR adobe OR github OR linkedin OR audible OR duolingo)",
  ")",
].join(" ");

const AMOUNT_RE = /(?:₹|rs\.?|inr)\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
const USD_RE = /(?:\$|usd)\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;

type GmailList = { messages?: { id: string }[]; nextPageToken?: string };
type GmailMsg = { id: string; snippet?: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } };

/** Scan Gmail receipts and turn them into transactions. Calls onProgress(done, total). */
export async function scanGmail(onProgress?: (done: number, total: number) => void, usdToInr = 88): Promise<Transaction[]> {
  const token = await getToken(GMAIL_SCOPE);
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.searchParams.set("q", RECEIPT_QUERY);
    url.searchParams.set("maxResults", "100");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page = await gfetch<GmailList>(url.toString(), token);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < 300);

  const out: Transaction[] = [];
  let done = 0;
  for (let i = 0; i < ids.length; i += 10) {
    const batch = await Promise.all(
      ids.slice(i, i + 10).map((id) =>
        gfetch<GmailMsg>(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`,
          token,
        ).catch(() => null),
      ),
    );
    for (const msg of batch) {
      if (!msg) continue;
      const headers = msg.payload?.headers ?? [];
      const subject = headers.find((h) => h.name === "Subject")?.value ?? "";
      const from = (headers.find((h) => h.name === "From")?.value ?? "").replace(/<.*>/, "").replace(/"/g, "").trim();
      const text = `${subject} ${msg.snippet ?? ""}`;
      // Skip refunds and failed payments
      if (/refund|failed|declined|unsuccessful|reversed/i.test(text)) continue;
      let amount: number | null = null;
      const inr = text.match(AMOUNT_RE);
      if (inr) amount = parseFloat(inr[1].replace(/,/g, ""));
      else {
        const usd = text.match(USD_RE);
        if (usd) amount = Math.round(parseFloat(usd[1].replace(/,/g, "")) * usdToInr);
      }
      if (!amount || amount <= 0 || amount > 100_000) continue;
      const date = new Date(Number(msg.internalDate ?? Date.now())).toISOString().slice(0, 10);
      out.push({ date, description: `${from} ${subject}`.trim(), amount, source: "gmail" });
    }
    done += batch.length;
    onProgress?.(done, ids.length);
  }
  return out;
}

/* --------------------------------- Calendar -------------------------------- */

/** Key stored in the event's private extended properties: one reminder per sub per renewal date. */
export const reminderKey = (s: Pick<Subscription, "id" | "nextCharge">) => `${s.id}:${s.nextCharge}`;

type EventList = { items?: { id: string }[] };

const CAL_LINKED_KEY = "subzero.calendarLinked";

/** True once the user has connected Calendar in this browser (survives reloads; the token does not). */
export const calendarLinked = () => {
  try {
    return localStorage.getItem(CAL_LINKED_KEY) === "1";
  } catch {
    return false;
  }
};

export async function connectCalendar(): Promise<void> {
  await getToken(CAL_SCOPE);
  try {
    localStorage.setItem(CAL_LINKED_KEY, "1");
  } catch {
    /* storage unavailable: the user will simply be asked again next time */
  }
}

/** True if a SubZero reminder for this renewal already exists in the user's primary calendar. */
export async function calendarReminderExists(s: Subscription): Promise<boolean> {
  const token = await getToken(CAL_SCOPE);
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("privateExtendedProperty", `subzeroKey=${reminderKey(s)}`);
  url.searchParams.set("maxResults", "1");
  url.searchParams.set("showDeleted", "false");
  const res = await gfetch<EventList>(url.toString(), token);
  return (res.items?.length ?? 0) > 0;
}

/** Add a 9:00 AM reminder the day before renewal, unless one already exists. Returns "added" or "exists". */
export async function addCalendarReminder(s: Subscription, currency = "₹"): Promise<"added" | "exists"> {
  if (await calendarReminderExists(s)) return "exists";
  const token = await getToken(CAL_SCOPE);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  const d = new Date(s.nextCharge + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  const day = d.toISOString().slice(0, 10);
  await gfetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", token, {
    method: "POST",
    body: JSON.stringify({
      summary: `${s.name} renews tomorrow: ${currency}${s.amount}`,
      description: `${s.name} (${s.cycle}) will charge ${currency}${s.amount} on ${s.nextCharge}. Keep it or cancel it today.\n\nAdded by SubZero.`,
      start: { dateTime: `${day}T09:00:00`, timeZone: tz },
      end: { dateTime: `${day}T09:15:00`, timeZone: tz },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 0 }] },
      extendedProperties: { private: { subzeroKey: reminderKey(s), subzeroId: s.id } },
    }),
  });
  return "added";
}
