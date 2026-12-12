import type { Subscription } from "./types.ts";

const fmtDate = (iso: string) => iso.replace(/-/g, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

function minusDays(iso: string, days: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Stable UID per subscription + renewal date, so re-importing the same file doesn't duplicate in most calendar apps. */
export const reminderUid = (s: Subscription) => `subzero-${s.id}-${s.nextCharge}@subzero.app`;

export function reminderDate(s: Subscription, daysBefore = 1) {
  return minusDays(s.nextCharge, daysBefore);
}

/** Build one .ics file with an all-day reminder the day before each renewal. */
export function buildIcs(subs: Subscription[], currency = "₹", daysBefore = 1): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const events = subs.map((s) => {
    const day = reminderDate(s, daysBefore);
    const next = minusDays(day, -1);
    return [
      "BEGIN:VEVENT",
      `UID:${reminderUid(s)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${fmtDate(day)}`,
      `DTEND;VALUE=DATE:${fmtDate(next)}`,
      `SUMMARY:${esc(`${s.name} renews tomorrow: ${currency}${s.amount}`)}`,
      `DESCRIPTION:${esc(`${s.name} (${s.cycle}) will charge ${currency}${s.amount} on ${s.nextCharge}. Keep it or cancel it today. Added by SubZero.`)}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:PT9H",
      `DESCRIPTION:${esc(`${s.name} renews tomorrow`)}`,
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n");
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SubZero//Renewal reminders//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
}
