# SubZero: burn the subscriptions you forgot

[![Live app](https://img.shields.io/badge/live%20app-subzero--lyart.vercel.app-111?style=for-the-badge)](https://subzero-lyart.vercel.app)
[![Watch the demo](https://img.shields.io/badge/watch-demo%20on%20YouTube-ff0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/DHO9RafE1mU)
[![Built with OpenUI](https://img.shields.io/badge/built%20with-OpenUI-ffd23f?style=for-the-badge&labelColor=111)](https://github.com/thesysdev/openui)

> SubZero finds every recurring charge in your payments and answers with **interactive screens, not chat text**. Ask *"What can I cut?"* and you get a savings simulator with toggles. Ask *"Remind me before renewals over ₹500"* and you get a checklist that adds calendar reminders and skips the ones that already exist.

<table>
<tr>
<td width="50%">

### ▶ Watch the 75-second demo
[![Watch the SubZero demo](https://img.youtube.com/vi/DHO9RafE1mU/hqdefault.jpg)](https://youtu.be/DHO9RafE1mU)

</td>
<td width="50%">

### Try it now (no account)
1. Open **[subzero-lyart.vercel.app](https://subzero-lyart.vercel.app)**
2. Click **Launch App**, then **Try sample data**
3. Ask *"What can I cut?"* and move the toggles
4. Click **Remind** on a row, then watch for *"Already in calendar"*

</td>
</tr>
</table>

---

## Contents

- [What it does](#what-it-does)
- [See it in action](#see-it-in-action)
- [Run it locally](#run-it-locally)
- [Choose a model](#choose-a-model)
- [Fallback and offline quick view](#fallback-and-offline-quick-view)
- [Google Calendar and Gmail (optional)](#google-calendar-and-gmail-optional)
- [Deploy](#deploy)
- [Project map](#project-map)
- [Demo video](#demo-video)
- [Notes and limits](#notes-and-limits)

---

## What it does

| | |
|---|---|
| 📥 **Bring data in once** | Upload a bank or card CSV, or scan Gmail receipts (read-only). Data stays in your browser. |
| 🔁 **Detect subscriptions** | Weekly, monthly, quarterly and yearly charges, by interval and amount. Price hikes too (₹499 → ₹649). |
| 🧩 **Generated screens** | The AI composes 12 custom components inside one `Canvas`: stats, tables, spotlights, bar charts, insights, timelines, reminders, a savings simulator, cancel guides, messages and follow-ups. |
| ⚡ **Act, don't just read** | Keep / Cancel / Remind on every row. Mark things to cancel. Follow the cancel steps. |
| 🔕 **No duplicate reminders** | With Google Calendar, each reminder carries a hidden key (subscription + renewal date). SubZero skips it if that key already exists. Without Google, it downloads a standard `.ics` file with stable UIDs. |

<details>
<summary><b>Why the numbers are trustworthy</b> (click)</summary>

The model never does arithmetic or invents amounts. Detection runs in plain TypeScript (`src/lib/detect.ts`, unit-tested). The model receives pre-formatted figures and **subscription ids**. The components look up the real values by id and compute totals themselves.

</details>

---

## See it in action

| Screen | What you do | What happens |
|---|---|---|
| **Overview** | Try sample data | A stats row, a sortable table and a category chart stream in |
| **Price hike** | Hover the Netflix row | The row shows *↑ was ₹499* and the increase |
| **Savings** | "What can I cut?" | Toggle subscriptions and watch the yearly total change |
| **Reminders** | "Remind me before renewals over ₹500" | Ones already in your calendar are marked *Already in calendar* |
| **Cancel** | "How do I cancel Cult.fit?" | Step-by-step cancel guide |
| **AI model** | Click *Change* in the sidebar | Pick Built-in, Gemini, Groq, OpenRouter, OpenAI, Ollama or LM Studio, with your own key |

<details>
<summary><b>Phone layout</b> (click)</summary>

Under 600px, the subscription table becomes stacked cards, and the bar charts shrink to fit.

</details>

---

## Run it locally

```bash
npm install
cp .env.example .env.local   # then set the model (see below)
npm run dev                  # http://localhost:3000 (3001 if 3000 is taken)
npm test                     # detection, LLM and quick-view tests (Node 22+)
```

<details>
<summary><b>Environment variables</b> (click)</summary>

| Variable | Needed? | What it does |
|---|---|---|
| `LLM_BASE_URL` | Yes (or use Built-in) | OpenAI-compatible endpoint |
| `LLM_MODEL` | Yes | Model id. A comma-separated list is a fallback chain. |
| `LLM_API_KEY` | Hosted providers | Not needed for local servers |
| `LLM_FALLBACK_BASE_URL`, `LLM_FALLBACK_API_KEY`, `LLM_FALLBACK_MODEL` | Optional | A second provider after the list |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Optional | Enables Gmail scan and Calendar reminders |

`.env.local` is git-ignored. Never commit keys.

</details>

---

## Choose a model

You can set this in `.env.local`, or in the app under **AI model → Change** (your key stays in your browser).

| Provider | `LLM_BASE_URL` | Example `LLM_MODEL` | Key |
|---|---|---|---|
| Gemini (hosted) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.5-flash` | Google AI Studio key |
| Groq (hosted) | `https://api.groq.com/openai/v1` | `openai/gpt-oss-120b` | Groq key |
| Ollama (local) | `http://localhost:11434/v1` | `qwen2.5:7b` | None |
| OpenRouter, OpenAI, LM Studio | see `.env.example` | | |

<details>
<summary><b>Notes on models</b> (click)</summary>

- **Gemini:** tested with `gemini-3.5-flash`. `gemini-2.5-flash` returned "no longer available to new users" at the time of testing.
- **Ollama:** the 7B model needs roughly 5 GB of free RAM. Set `OLLAMA_ORIGINS` so the browser can call it (the app's AI panel shows the exact command for your OS).
- **Quality:** a strong model gives better layouts. Small models sometimes write invalid OpenUI Lang. OpenUI drops the invalid parts and renders the rest.

</details>

---

## Fallback and offline quick view

```
primary model → next model in LLM_MODEL → LLM_FALLBACK_* provider
                                              │
                          all failed or offline?
                                              │
              quick view for the 5 starter questions (no AI)
              + "AI is busy, showing a quick view" banner
```

- On a 429 or 5xx, the server tries the next option. The busy card appears only when every option fails.
- The **quick view** is computed on your device with the same components, so the five starter questions still work with no AI.
- Other questions show the overview plus a busy card with **Use your own key** and **Retry**.
- Answers are cached in the browser per question and data fingerprint. Repeating a question makes no new model call.

---

## Google Calendar and Gmail (optional)

<details>
<summary><b>Setup, step by step</b> (click)</summary>

1. Google Cloud Console → create a project → enable the **Gmail API** and the **Google Calendar API**.
2. OAuth consent screen → External → add yourself as a test user. Scopes: `gmail.readonly` and `calendar.events`.
3. Credentials → OAuth client ID → *Web application*. Add these to Authorized JavaScript origins: `http://localhost:3000` and your Vercel URL.
4. Put the client ID in `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and restart.

Sign-in uses Google Identity Services in the browser. There is no client secret and no server storage. Only receipt subject lines and snippets are read, and only the merchant, amount and date are kept.

</details>

---

## Deploy

1. Push to GitHub.
2. Import the repo in Vercel and add the environment variables.
3. Deploy. Then add the Vercel URL to the OAuth client's JavaScript origins.

Set the variables for **Production and Preview**. Redeploy after changing any of them, because `NEXT_PUBLIC_` values are baked in at build time.

---

## Project map

```
src/app/page.tsx            Landing page
src/app/app/page.tsx        Workspace: data sources, prompts, OpenUI <Renderer>
src/app/api/chat/route.ts   Streams OpenUI Lang from the model (Node runtime, so local servers work)
src/lib/llm.ts              Providers, settings, browser-side calls for local servers
src/lib/library.tsx         OpenUI component library and generated system prompt
src/lib/quick.ts            Offline quick-view screens and the answer cache
src/lib/detect.ts           Recurring-charge detection (tested)
src/lib/csv.ts              Bank CSV parser (DD/MM dates, debit/credit or signed columns)
src/lib/google.ts           Gmail receipt scan and Calendar reminders with the duplicate check
src/lib/ics.ts              .ics reminder export
src/components/store.tsx    Shared state the generated components read and act on
video/                      Demo video scripts, recorded responses, storyboard kit
```

---

## Demo video

- **Watch:** [youtu.be/DHO9RafE1mU](https://youtu.be/DHO9RafE1mU)
- The cut plays a real recording of the app. The model answers came from the app's fallback chain during the capture, so they show what the app produces with the saved responses in `video/responses/`.
- Sample data only. No real Gmail or bank data is in the video.
- Rebuild the video: see [`video/kit/README.md`](video/kit/README.md).

---

## Notes and limits

- Sample data is fake. Don't demo with a real statement.
- The system prompt is built in the browser and sent to `/api/chat`. Add rate limiting before a public launch, so the endpoint isn't an open proxy for your API key.
- For production in India, use RBI's Account Aggregator framework for consented bank data instead of CSV uploads.
