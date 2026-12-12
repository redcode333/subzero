"use client";

import { useEffect, useMemo, useState } from "react";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { daysUntil, fmtDate, fmtMoney, useStore } from "@/components/store";
import { reminderKey } from "@/lib/google";
import type { Subscription } from "@/lib/types.ts";

/* ------------------------------------------------------------------ helpers */

const TONES = ["neutral", "good", "warn", "bad", "info"] as const;
type Tone = (typeof TONES)[number];

function useSubs(ids: string[] | undefined) {
  const { byId } = useStore();
  return useMemo(() => (ids ?? []).map((id) => byId[id]).filter(Boolean) as Subscription[], [ids, byId]);
}

const cycleLabel: Record<Subscription["cycle"], string> = { weekly: "/wk", monthly: "/mo", quarterly: "/qtr", yearly: "/yr" };

function StatusPill({ s }: { s: Subscription }) {
  const { statuses } = useStore();
  const st = statuses[s.id];
  if (!st) return null;
  const label = st === "cancel" ? "Cancelling" : st === "keep" ? "Keeping" : "Reviewing";
  return <span className={`pill pill-${st}`}>{label}</span>;
}

function RowActions({ s, compact = false }: { s: Subscription; compact?: boolean }) {
  const { setStatus, statuses, remind, reminders } = useStore();
  const reminded = reminders[reminderKey(s)];
  const st = statuses[s.id];
  return (
    <div className="row-actions">
      <button className={`nb-btn sm ${st === "keep" ? "on-green" : ""}`} onClick={() => setStatus(s.id, "keep")}>Keep</button>
      <button className={`nb-btn sm ${st === "cancel" ? "on-red" : ""}`} onClick={() => setStatus(s.id, "cancel")}>Cancel</button>
      <button className="nb-btn sm yellow" onClick={() => remind([s.id])} title={`Reminder on ${fmtDate(s.nextCharge)} eve`}>
        {reminded === "exists" ? "In calendar ✓" : reminded ? "Reminded ✓" : compact ? "Remind" : "Remind me"}
      </button>
    </div>
  );
}

/* --------------------------------------------------------------- components */

const Stats = defineComponent({
  name: "Stats",
  description:
    "A row of 2-4 big number tiles. Copy values exactly from the context summary (already formatted strings like '₹6,213'). Use tone 'bad' for money leaking, 'good' for savings.",
  props: z.object({
    items: z
      .array(
        z.object({
          label: z.string(),
          value: z.string().describe("Display value, e.g. '₹6,213' or '10'"),
          hint: z.string().optional(),
          tone: z.enum(TONES).optional(),
        }),
      )
      .describe("2 to 4 tiles"),
  }),
  component: ({ props }) => (
    <div className="stats">
      {props.items?.map((it, i) => (
        <div key={i} className={`nb-card stat tone-${(it.tone ?? "neutral") as Tone}`}>
          <div className="stat-label">{it.label}</div>
          <div className="stat-value">{it.value}</div>
          {it.hint && <div className="stat-hint">{it.hint}</div>}
        </div>
      ))}
    </div>
  ),
});

const SubscriptionTable = defineComponent({
  name: "SubscriptionTable",
  description:
    "Interactive table of subscriptions with Keep / Cancel / Remind buttons per row and a computed total. Pass subscription ids from context; the component looks up real amounts and dates itself.",
  props: z.object({
    title: z.string(),
    ids: z.array(z.string()).describe("Subscription ids from context, in the order to show"),
    note: z.string().optional().describe("One short line under the title"),
  }),
  component: function SubscriptionTableView({ props }) {
    const { currency } = useStore();
    const subs = useSubs(props.ids);
    const total = subs.reduce((a, s) => a + s.monthlyCost, 0);
    return (
      <section className="nb-card block">
        <header className="block-head">
          <h3>{props.title}</h3>
          {props.note && <p>{props.note}</p>}
        </header>
        <div className="table-wrap">
          <table className="nb-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Price</th>
                <th>Per month</th>
                <th>Next charge</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div className="svc">
                      <span className="svc-dot" data-cat={s.category}>{s.name[0]}</span>
                      <div>
                        <strong>{s.name}</strong> <StatusPill s={s} />
                        <div className="muted">
                          {s.category}
                          {s.confidence === "low" && " · seen once"}
                          {s.priceChange && s.priceChange.to > s.priceChange.from && (
                            <span className="hike"> · ↑ was {fmtMoney(s.priceChange.from, currency)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="mono">
                    {fmtMoney(s.amount, currency)}
                    <span className="muted">{cycleLabel[s.cycle]}</span>
                  </td>
                  <td className="mono">{fmtMoney(s.monthlyCost, currency)}</td>
                  <td>
                    {fmtDate(s.nextCharge)}
                    <div className="muted">{daysUntil(s.nextCharge) <= 0 ? "today" : `in ${daysUntil(s.nextCharge)}d`}</div>
                  </td>
                  <td>
                    <RowActions s={s} compact />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{subs.length} subscriptions</td>
                <td />
                <td className="mono strong">{fmtMoney(Math.round(total), currency)}</td>
                <td colSpan={2} className="muted">{fmtMoney(Math.round(total * 12), currency)} a year</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    );
  },
});

const Spotlight = defineComponent({
  name: "Spotlight",
  description: "One big card focusing on a single subscription with a headline and why it matters (e.g. biggest cost, price hike, renewing tomorrow).",
  props: z.object({
    id: z.string(),
    headline: z.string(),
    reason: z.string().describe("One or two sentences, using numbers from context"),
  }),
  component: function SpotlightView({ props }) {
    const { byId, currency } = useStore();
    const s = byId[props.id];
    if (!s) return null;
    return (
      <section className="nb-card block spotlight">
        <div className="spot-left">
          <span className="tag">{s.category}</span>
          <h3>{props.headline}</h3>
          <p>{props.reason}</p>
          <RowActions s={s} />
        </div>
        <div className="spot-right">
          <div className="spot-name">{s.name}</div>
          <div className="spot-amt">{fmtMoney(s.amount, currency)}</div>
          <div className="muted">{s.cycle} · next {fmtDate(s.nextCharge)}</div>
          <div className="spot-year">{fmtMoney(s.yearlyCost, currency)}/yr</div>
        </div>
      </section>
    );
  },
});

const BarChart = defineComponent({
  name: "BarChart",
  description: "Horizontal bar chart. Use for spend by category or comparing services. Values must come from context.",
  props: z.object({
    title: z.string(),
    data: z.array(z.object({ label: z.string(), value: z.number() })),
    unit: z.string().optional().describe("Prefix like '₹' (default) or suffix text"),
  }),
  component: function BarChartView({ props }) {
    const { currency } = useStore();
    const data = props.data ?? [];
    const max = Math.max(1, ...data.map((d) => d.value ?? 0));
    const colors = ["c1", "c2", "c3", "c4", "c5", "c6"];
    return (
      <section className="nb-card block">
        <header className="block-head">
          <h3>{props.title}</h3>
        </header>
        <div className="bars">
          {data.map((d, i) => (
            <div key={i} className="bar-row">
              <div className="bar-label">{d.label}</div>
              <div className="bar-track">
                <div className={`bar-fill ${colors[i % colors.length]}`} style={{ width: `${Math.max(4, ((d.value ?? 0) / max) * 100)}%` }} />
              </div>
              <div className="bar-val mono">{fmtMoney(Math.round(d.value ?? 0), props.unit ?? currency)}</div>
            </div>
          ))}
        </div>
      </section>
    );
  },
});

const Insight = defineComponent({
  name: "Insight",
  description: "A short callout. tone: good (savings), warn (price hike / renewing soon), bad (waste), info (neutral tip).",
  props: z.object({
    tone: z.enum(TONES),
    title: z.string(),
    body: z.string(),
  }),
  component: ({ props }) => (
    <div className={`nb-card insight tone-${props.tone ?? "info"}`}>
      <div className="insight-icon">{{ good: "✓", warn: "!", bad: "✕", info: "i", neutral: "•" }[props.tone ?? "info"]}</div>
      <div>
        <strong>{props.title}</strong>
        <p>{props.body}</p>
      </div>
    </div>
  ),
});

const RenewalTimeline = defineComponent({
  name: "RenewalTimeline",
  description: "Upcoming renewals on a vertical timeline, sorted by date automatically. Use for 'what's due', 'this week', 'next month'.",
  props: z.object({ title: z.string(), ids: z.array(z.string()) }),
  component: function TimelineView({ props }) {
    const { currency } = useStore();
    const subs = useSubs(props.ids).slice().sort((a, b) => a.nextCharge.localeCompare(b.nextCharge));
    return (
      <section className="nb-card block">
        <header className="block-head">
          <h3>{props.title}</h3>
        </header>
        <ol className="timeline">
          {subs.map((s) => {
            const d = daysUntil(s.nextCharge);
            return (
              <li key={s.id} className={d <= 3 ? "soon" : ""}>
                <div className="tl-date">
                  <span>{fmtDate(s.nextCharge).split(" ").slice(0, 2).join(" ")}</span>
                  <small>{d <= 0 ? "today" : `in ${d}d`}</small>
                </div>
                <div className="tl-body">
                  <strong>{s.name}</strong> <StatusPill s={s} />
                  <span className="mono">{fmtMoney(s.amount, currency)}</span>
                </div>
                <RowActions s={s} compact />
              </li>
            );
          })}
        </ol>
      </section>
    );
  },
});

const ReminderPlan = defineComponent({
  name: "ReminderPlan",
  description:
    "Checklist to add renewal reminders to the calendar in one tap. Shows which reminders already exist so nothing is added twice. Use when the user asks to be reminded.",
  props: z.object({ title: z.string(), ids: z.array(z.string()) }),
  component: function ReminderPlanView({ props }) {
    const { reminders, remind, checkReminders, currency } = useStore();
    const subs = useSubs(props.ids);
    const [picked, setPicked] = useState<Record<string, boolean>>({});
    const [busy, setBusy] = useState(false);
    const idsKey = subs.map((s) => s.id).join(",");

    useEffect(() => {
      checkReminders(idsKey ? idsKey.split(",") : []);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idsKey]);

    const chosen = subs.filter((s) => picked[s.id] ?? true);
    return (
      <section className="nb-card block">
        <header className="block-head">
          <h3>{props.title}</h3>
          <p>A reminder pops up at 9 AM the day before each charge.</p>
        </header>
        <ul className="checklist">
          {subs.map((s) => {
            const state = reminders[reminderKey(s)];
            return (
              <li key={s.id} className={state ? "done" : ""}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked[s.id] ?? true}
                    onChange={(e) => setPicked((p) => ({ ...p, [s.id]: e.target.checked }))}
                  />
                  <span>
                    <strong>{s.name}</strong> · {fmtMoney(s.amount, currency)} on {fmtDate(s.nextCharge)}
                  </span>
                </label>
                <span className={`pill ${state ? "pill-keep" : "pill-new"}`}>
                  {state === "exists" ? "Already in calendar" : state ? "Added" : "New"}                </span>
              </li>
            );
          })}
        </ul>
        <div className="block-foot">
          <button
            className="nb-btn yellow"
            disabled={busy || chosen.length === 0}
            onClick={async () => {
              setBusy(true);
              await remind(chosen.map((s) => s.id));
              setBusy(false);
            }}
          >
            {busy ? "Adding…" : chosen.length ? `Add ${chosen.length} reminder${chosen.length === 1 ? "" : "s"}` : "All set ✓"}
          </button>
        </div>
      </section>
    );
  },
});

const SavingsSimulator = defineComponent({
  name: "SavingsSimulator",
  description:
    "Interactive what-if: the user toggles subscriptions off and sees monthly/yearly savings live. preselected = ids you suggest cutting (unused, duplicates, price hikes).",
  props: z.object({
    title: z.string(),
    ids: z.array(z.string()),
    preselected: z.array(z.string()).optional(),
  }),
  component: function SimView({ props }) {
    const { currency, setStatus, notify } = useStore();
    const subs = useSubs(props.ids);
    // The screen streams in, so the simulator mounts before its preselected list arrives. Re-sync when it changes.
    const preselectedKey = (props.preselected ?? []).join(",");
    const [off, setOff] = useState<Record<string, boolean>>(() => Object.fromEntries((props.preselected ?? []).map((id) => [id, true])));
    useEffect(() => {
      setOff(Object.fromEntries(preselectedKey ? preselectedKey.split(",").map((id) => [id, true]) : []));
    }, [preselectedKey]);
    const saving = subs.filter((s) => off[s.id]).reduce((a, s) => a + s.monthlyCost, 0);
    return (
      <section className="nb-card block sim">
        <header className="block-head">
          <h3>{props.title}</h3>
        </header>
        <div className="sim-grid">
          <div className="sim-list">
            {subs.map((s) => (
              <button key={s.id} className={`toggle ${off[s.id] ? "off" : ""}`} onClick={() => setOff((o) => ({ ...o, [s.id]: !o[s.id] }))}>
                <span className="switch" />
                <span className="t-name">{s.name}</span>
                <span className="mono">{fmtMoney(s.monthlyCost, currency)}/mo</span>
              </button>
            ))}
          </div>
          <div className="sim-total">
            <div className="muted">You'd save</div>
            <div className="sim-big">{fmtMoney(Math.round(saving), currency)}<small>/mo</small></div>
            <div className="sim-year">{fmtMoney(Math.round(saving * 12), currency)} a year</div>
            <button
              className="nb-btn red"
              disabled={!saving}
              onClick={() => {
                const ids = subs.filter((s) => off[s.id]);
                ids.forEach((s) => setStatus(s.id, "cancel"));
                notify(`Marked ${ids.length} to cancel. Check the cancel steps next.`);
              }}
            >
              Mark these to cancel
            </button>
          </div>
        </div>
      </section>
    );
  },
});

const CancelGuide = defineComponent({
  name: "CancelGuide",
  description:
    "Step-by-step help to cancel one subscription. Give 3-5 short, general steps (e.g. Account > Membership > Cancel) and remind the user to check the app since menus change.",
  props: z.object({ id: z.string(), steps: z.array(z.string()) }),
  component: function CancelGuideView({ props }) {
    const { byId, setStatus, statuses, currency } = useStore();
    const s = byId[props.id];
    if (!s) return null;
    const done = statuses[s.id] === "cancel";
    return (
      <section className="nb-card block">
        <header className="block-head">
          <h3>Cancel {s.name}</h3>
          <p>
            Do it before {fmtDate(s.nextCharge)} to avoid the next {fmtMoney(s.amount, currency)} charge.
          </p>
        </header>
        <ol className="steps">
          {(props.steps ?? []).map((st, i) => (
            <li key={i}>
              <span className="step-n">{i + 1}</span>
              {st}
            </li>
          ))}
        </ol>
        <p className="muted small">Menus change often, so check the app if a step looks different.</p>
        <div className="block-foot">
          <button className={`nb-btn ${done ? "on-green" : "red"}`} onClick={() => setStatus(s.id, "cancel")}>
            {done ? "Marked as cancelled ✓" : "I cancelled it"}
          </button>
        </div>
      </section>
    );
  },
});

const FollowUps = defineComponent({
  name: "FollowUps",
  description: "2-4 short suggested next questions shown as clickable chips. Put this last in every response.",
  props: z.object({ questions: z.array(z.string()) }),
  component: function FollowUpsView({ props }) {
    const { ask } = useStore();
    return (
      <div className="followups">
        {(props.questions ?? []).map((q, i) => (
          <button key={i} className="chip" onClick={() => ask(q)}>
            {q} →
          </button>
        ))}
      </div>
    );
  },
});

const Message = defineComponent({
  name: "Message",
  description: "A short plain-text answer (1-3 sentences). Use for direct answers, or when there is no data yet.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p className="nb-card message">{props.text}</p>,
});

const Canvas = defineComponent({
  name: "Canvas",
  description: "Root of every response: a titled canvas holding the blocks in order.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    children: z.array(
      z.union([
        Stats.ref,
        SubscriptionTable.ref,
        Spotlight.ref,
        BarChart.ref,
        Insight.ref,
        RenewalTimeline.ref,
        ReminderPlan.ref,
        SavingsSimulator.ref,
        CancelGuide.ref,
        Message.ref,
        FollowUps.ref,
      ]),
    ),
  }),
  component: ({ props, renderNode }) => (
    <div className="canvas">
      <div className="canvas-head">
        <h2>{props.title}</h2>
        {props.subtitle && <p>{props.subtitle}</p>}
      </div>
      <div className="canvas-body">{props.children ? renderNode(props.children) : null}</div>
    </div>
  ),
});

export const library = createLibrary({
  components: [Canvas, Stats, SubscriptionTable, Spotlight, BarChart, Insight, RenewalTimeline, ReminderPlan, SavingsSimulator, CancelGuide, Message, FollowUps],
  root: "Canvas",
});

export const systemPrompt = library.prompt({
  preamble:
    "You are SubZero, an assistant that audits the user's recurring subscriptions. You never reply with prose: every answer is an interactive screen built from the components below. The user's real data is given in a CONTEXT message as JSON.",
  additionalRules: [
    "ARGUMENTS ARE POSITIONAL. Never write name = value inside a call. WRONG: Canvas(title = \"Overview\", children = [...]). RIGHT: Canvas(\"Overview\", \"subtitle\", [...]). Anything written with a name inside a call is silently dropped and the screen comes out blank.",
    "Every response is ONE line-per-statement program: root = Canvas(title, subtitle, [blocks...]). FollowUps is one of the blocks inside the Canvas list, never a separate argument.",
    "Pick blocks from the user's question: 'renews / due this week' -> RenewalTimeline with CONTEXT.summary.dueThisWeekIds. 'prices went up' -> Spotlight for each id in CONTEXT.summary.priceHikeIds plus an Insight. 'cut / save' -> SavingsSimulator. 'cancel X' -> CancelGuide for that id. 'remind me' -> ReminderPlan. Overview -> Stats, SubscriptionTable, BarChart, Insight.",
    "Example 1, overview (values here are illustrative: copy the real ones from CONTEXT):\nroot = Canvas(\"Your subscriptions\", \"Everything recurring, in one place\", [stats, table, fu])\nstats = Stats([{label: \"Monthly\", value: \"₹5,779\", tone: \"bad\"}, {label: \"Yearly\", value: \"₹69,343\"}, {label: \"Due this week\", value: \"4\", tone: \"warn\"}])\ntable = SubscriptionTable(\"All subscriptions\", [\"netflix\", \"spotify\", \"notion\"], \"Sorted as listed\")\nfu = FollowUps([\"What can I cut?\", \"Which prices went up?\"])",
    "Example 2, savings (ids must exist in CONTEXT.subscriptions):\nroot = Canvas(\"Where to cut\", \"Toggle off what you don't use\", [sim, fu])\nsim = SavingsSimulator(\"Cut candidates\", [\"netflix\", \"spotify\", \"cult-fit\"], [\"netflix\"])\nfu = FollowUps([\"How do I cancel Netflix?\", \"What renews this week?\"])",
    "Example 3, cancel help (one id, 3-5 steps):\nroot = Canvas(\"Cancel Netflix\", \"Do it before the next charge\", [guide, fu])\nguide = CancelGuide(\"netflix\", [\"Sign in to Netflix on the web\", \"Open Account and choose Cancel Membership\", \"Confirm, then check for a confirmation email\"])\nfu = FollowUps([\"Which prices went up?\", \"What else can I cut?\"])",
    "NO NUMBERS YOU WORKED OUT. Never write a total, sum, difference, saving, percentage or yearly figure in any text (Insight body, Message, Spotlight reason). Forbidden examples: 'saves ₹788/month', 'adds ₹170', '₹2,040 annually'. Say 'see the simulator' or 'see the table' instead, and only quote an amount that appears verbatim in CONTEXT.",
    "Every response is a single Canvas with 2 to 6 blocks, and ends with FollowUps.",
    "Only use subscription ids that appear in CONTEXT.subscriptions. Never invent services, amounts or dates.",
    "Copy money values from CONTEXT (fields ending in 'Text' are pre-formatted). Do not do arithmetic yourself: SubscriptionTable, SavingsSimulator and RenewalTimeline compute totals from ids.",
    "For an overview: Stats (monthly total, yearly total, count, due this week), SubscriptionTable of all ids, BarChart of CONTEXT.summary.byCategory, then an Insight about price hikes or the biggest cost.",
    "'Remind me' requests -> ReminderPlan. 'What can I cut' / savings -> SavingsSimulator with sensible preselected ids. 'How do I cancel X' -> CancelGuide. 'What's due' -> RenewalTimeline.",
    "Respect CONTEXT.statuses: don't suggest cutting what the user chose to keep; mention items marked to cancel.",
    "If CONTEXT.subscriptions is empty, return a Canvas with a Message telling the user to upload a statement, scan Gmail or load the sample, plus FollowUps.",
    "Use Indian English, short labels, and the ₹ symbol.",
  ],
});
