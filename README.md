# SubZero: burn the subscriptions you forgot

**Live app:** https://subzero-lyart.vercel.app (click **Try sample data**)

SubZero finds every recurring charge in your payments and answers questions with **generated, interactive screens instead of chat text**. It's built on [OpenUI](https://github.com/thesysdev/openui): the model writes OpenUI Lang, and SubZero's own component library renders it live as it streams.

Ask *"What can I cut?"* and you get a savings simulator with toggles. Ask *"Remind me before renewals over â‚¹500"* and you get a checklist that adds calendar reminders and skips ones that already exist.

## What it does

- **Bring data in once.** Upload a bank or card CSV, or scan Gmail receipts (read-only). Data stays in your browser.
- **Detect subscriptions.** Weekly, monthly, quarterly and yearly charges are detected by interval and amount, including price hikes (â‚¹499 â†’ â‚¹649).
- **Generated screens.** The AI composes 12 custom components: `Stats`, `SubscriptionTable`, `Spotlight`, `BarChart`, `Insight`, `RenewalTimeline`, `ReminderPlan`, `SavingsSimulator`, `CancelGuide`, `Message`, `FollowUps`, all inside a `Canvas` root.
- **Act, don't just read.** Keep / Cancel / Remind on every row; mark things to cancel; follow cancel steps.
- **Reminders without duplicates.** With Google Calendar connected, each reminder carries a hidden `subzeroKey` (subscription + renewal date). Before adding, SubZero searches for that key and skips it if found. Without Google, it downloads a standard `.ics` file with stable UIDs.

### Why the numbers are trustworthy
The model never does arithmetic or invents amounts. Detection runs in plain TypeScript (`src/lib/detect.ts`, unit-tested). The model receives pre-formatted figures and **subscription ids**; components look up the real values by id and compute totals themselves.

## Run it

```bash
npm install
cp .env.example .env.local   # then set the model settings below
npm run dev                  # http://localhost:3000 (or 3001 if 3000 is taken)
npm test                     # detection logic tests (Node 22+)
```

Click **Try sample data** for a full demo without any account.

### Model
`LLM_BASE_URL` + `LLM_MODEL` accept any OpenAI-compatible endpoint. `LLM_API_KEY` is optional, so local servers work without one. Examples are in `.env.example`:

- **Gemini (hosted):** `LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`, `LLM_MODEL=gemini-3.5-flash`, plus a key from Google AI Studio. Tested with this model. `gemini-2.5-flash` returned "no longer available to new users" at the time of testing.
- **Ollama (local):** `LLM_BASE_URL=http://localhost:11434/v1`, `LLM_MODEL=qwen2.5:7b`, no key. Needs roughly 5 GB of free RAM for the 7B model. Small models often break the layout, so expect to tune them.
- **OpenRouter, LM Studio:** see `.env.example`.

A strong model gives better layouts. Small models sometimes produce invalid OpenUI Lang; OpenUI drops invalid parts and renders the rest.

### Fallback and quick view
- `LLM_MODEL` accepts a comma-separated list. On a 429 or 5xx the server tries the next model.
- `LLM_FALLBACK_BASE_URL`, `LLM_FALLBACK_API_KEY` and `LLM_FALLBACK_MODEL` add a second provider after the list (this deployment uses Groq, `openai/gpt-oss-120b`).
- If every option fails, or you are offline, the app shows a quick view for the five starter questions, computed on your device with the same components and no AI. The banner says "AI is busy, showing a quick view". Other questions show the overview plus a busy card with "Use your own key" and Retry.
- Answers are cached in the browser per question and data fingerprint, so repeating a question does not call the model again.

### Demo video
`video/subzero-demo.mp4` (and the narrated `video/subzero-demo-voiced.mp4`) is a 75-second demo cut from a real recording of the app. The recorded answers in `video/responses/` came from the app's fallback chain during the capture: Gemini was rate-limited, so the answers came from `gemini-3.5-flash-lite` or Groq `openai/gpt-oss-120b`. The server does not log which model answered a successful request. The kit and rebuild steps are in `video/kit/README.md`.

### Optional: Gmail + Google Calendar
1. Google Cloud Console â†’ create a project â†’ enable **Gmail API** and **Google Calendar API**.
2. OAuth consent screen â†’ External â†’ add yourself as a test user. Scopes: `gmail.readonly`, `calendar.events`.
3. Credentials â†’ OAuth client ID â†’ *Web application* â†’ Authorized JavaScript origins: `http://localhost:3000` and your Vercel URL.
4. Put the client ID in `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and restart.

Sign-in uses Google Identity Services in the browser. No client secret, no server storage. Only receipt subject lines/snippets are read, and only merchant, amount and date are kept.

## Deploy
Push to GitHub â†’ import the repo in Vercel â†’ add the env vars below â†’ deploy. Add the Vercel URL to the OAuth client's JavaScript origins.

Env vars for Production and Preview: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` (use the same Gemini values as above). Optional: `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. Redeploy after changing any of them, because `NEXT_PUBLIC_` values are baked in at build time.

## Project map
```
src/app/page.tsx            Landing page
src/app/app/page.tsx        Workspace: data sources, prompts, OpenUI <Renderer>
src/app/api/chat/route.ts   Streams OpenUI Lang from the model (Node runtime, so local servers work)
src/lib/library.tsx         OpenUI component library + generated system prompt
src/lib/detect.ts           Recurring-charge detection (tested)
src/lib/csv.ts              Bank CSV parser (DD/MM dates, debit/credit or signed columns)
src/lib/google.ts           Gmail receipt scan + Calendar reminders with duplicate check
src/lib/ics.ts              .ics reminder export
src/components/store.tsx    Shared state the generated components read and act on
```

## Notes and limits
- Sample data is fake. Don't demo with a real statement.
- The system prompt is generated in the browser and sent to `/api/chat`. Before a public launch, add rate limiting so the endpoint isn't an open proxy for your API key.
- Next step for production in India: RBI's Account Aggregator framework for consented bank data instead of CSV uploads.
