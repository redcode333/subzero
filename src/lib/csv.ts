import type { Transaction } from "./types.ts";

/** Split one CSV line, respecting double-quoted fields. */
export function splitCsvLine(line: string, delimiter = ","): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Parse common bank date formats. Ambiguous a/b/yyyy dates are read as DD/MM (Indian banks). */
export function parseDate(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, " ");
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
  if (m) {
    let [d, mo] = [+m[1], +m[2]];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s,\-]*(\d{2,4})/);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return `${y}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(+m[1])}`;
  }
  m = s.match(/^([A-Za-z]{3})[A-Za-z]* (\d{1,2}),? (\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(+m[2])}`;
  return null;
}

export function parseAmount(raw: string): number | null {
  if (!raw) return null;
  const negative = /^\s*-|\(.*\)|\bdr\b/i.test(raw);
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  if (!isFinite(n)) return null;
  return negative ? -n : n;
}

const find = (headers: string[], patterns: RegExp[]) =>
  headers.findIndex((h) => patterns.some((p) => p.test(h)));

/**
 * Parse a bank statement CSV into debit transactions.
 * Handles: single signed "amount" column, or separate debit/withdrawal + credit/deposit columns.
 */
export function parseStatementCsv(text: string): { transactions: Transaction[]; warnings: string[] } {
  const warnings: string[] = [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { transactions: [], warnings: ["The file looks empty."] };

  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ",";

  // Some banks put a few info lines before the header row: find the first row that has a date-ish header.
  let headerIdx = lines.findIndex((l) => /date/i.test(l) && /(amount|debit|withdrawal|narration|description|details|particulars)/i.test(l));
  if (headerIdx === -1) headerIdx = 0;
  const headers = splitCsvLine(lines[headerIdx], delimiter).map((h) => h.toLowerCase());

  const dateCol = find(headers, [/^date$/, /txn date|transaction date|value date|posting date|date/]);
  const descCol = find(headers, [/narration|description|details|particulars|merchant|remarks|payee|name/]);
  const debitCol = find(headers, [/debit|withdrawal|dr amount|paid out|money out/]);
  const creditCol = find(headers, [/credit|deposit|cr amount|paid in|money in/]);
  const amountCol = find(headers, [/^amount|amount \(|amt|value/]);

  if (dateCol === -1 || descCol === -1 || (debitCol === -1 && amountCol === -1)) {
    return {
      transactions: [],
      warnings: ["Couldn't find date, description and amount columns. Expected headers like Date, Description, Amount (or Debit/Credit)."],
    };
  }

  const transactions: Transaction[] = [];
  let skipped = 0;
  for (const line of lines.slice(headerIdx + 1)) {
    const cells = splitCsvLine(line, delimiter);
    const date = parseDate(cells[dateCol] ?? "");
    const description = cells[descCol] ?? "";
    let amount: number | null = null;
    if (debitCol !== -1) {
      const debit = parseAmount(cells[debitCol] ?? "");
      if (debit && Math.abs(debit) > 0) amount = Math.abs(debit);
      else if (creditCol !== -1 && parseAmount(cells[creditCol] ?? "")) continue; // credit row
    }
    if (amount === null && amountCol !== -1) {
      const a = parseAmount(cells[amountCol] ?? "");
      // Signed column: negative = debit. If everything is positive we treat all as debits.
      if (a !== null && a !== 0) amount = a;
    }
    if (!date || !description || amount === null) {
      skipped++;
      continue;
    }
    transactions.push({ date, description, amount, source: "csv" });
  }

  // If the signed column had negatives, negatives are debits and positives are credits.
  const hasNegatives = transactions.some((t) => t.amount < 0);
  const debits = hasNegatives
    ? transactions.filter((t) => t.amount < 0).map((t) => ({ ...t, amount: -t.amount }))
    : transactions;

  if (skipped) warnings.push(`Skipped ${skipped} row(s) that had no readable date or amount.`);
  return { transactions: debits, warnings };
}
