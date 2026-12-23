# GoStudio Creative Agent — Product Engineering Intern Assignment

A chat web app where a user describes what they want and an agent built on the
**fal Agent SDK** (`@fal-ai/client@1.11.0-alpha.4`) creates or edits images and
videos. Reference products: fal.ai/agent, pollo.ai/agent.

## Run it

```bash
npm install
cp .env.example .env   # add FAL_KEY (AGENT permission preset) for live generation
npm run dev            # frontend :5173, API :8787
```

Production: `npm run build && npm start` (Express serves the built frontend + API on `PORT`, default 8787 — deployable as one service on Render/Railway/Fly).

**Vercel:** `vercel.json` + `api/index.mjs` are included — import the repo, set
`FAL_KEY` (AGENT preset) in Project → Settings → Environment Variables, deploy.
The Express app is exported without listening when `VERCEL` is set; `/api/*`
rewrites to the serverless function (maxDuration 300s for agent generations).

**Live-verified 2026-12-23:** real `agent.run()` generation end-to-end through
`POST /api/chat` (image returned, status completed). Two alpha quirks handled
in `server/index.mjs`: cost-approval input requests are auto-approved (the user
already pressed generate), and a completed generation returns operation +
artifact with the same id, which trips the SDK validator — the server recovers
by reading the raw response snapshot.

**No key?** The app still runs in clearly-labelled **Demo mode**: the server returns
placeholder media and the UI badges it "DEMO placeholder", so the full flow is
testable without spending fal credits. Live mode is detected via `GET /api/health`
and shown in the sidebar.

## What I built (Version 1) and why

Scope decision: in a 1–2 day budget, the core loop must be flawless before extras —
*describe → watch the agent work → get media → iterate on it.*

- **Chat-first creation** — prompt box, Enter to send, suggestion chips for cold start,
  typing indicator while the agent runs.
- **Auto / Image / Video modes** — Auto lets the agent decide (that's the point of an
  agent); explicit modes prefix the instruction for users who know what they want.
- **Photo attach + edit** — upload a photo, describe the edit; the server uploads it to
  fal storage and passes it as `input_image` content to the agent.
- **Iterate in-thread** — "✎ Edit this" on any generated image re-attaches it as the
  next edit input; download button on every result.
- **Conversation history** — chats persist in `localStorage`, sidebar to revisit past
  creations; the fal `conversation_id` is stored per chat so follow-ups continue the
  same agent conversation server-side.
- **Mobile-polished** — responsive layout, slide-in history drawer, safe-area padding,
  100dvh so the composer never hides behind mobile browser chrome.

## How the code works (for the review call)

```
src/App.tsx      Entire UI: chat state, history (localStorage), composer, media cards.
src/style.css    Dark, single-accent design system; mobile breakpoint at 760px.
server/index.mjs Express API. The ONLY place FAL_KEY exists — never shipped to browser.
```

Request flow:

1. Browser `POST /api/chat { prompt, mode, imageDataUrl?, conversationId? }`.
2. Server (live mode) uploads any attached photo via `fal.storage.upload()`, then calls
   `fal.agent.run({ input: [{ role:'user', content:[input_text, input_image?] }], conversation })`.
   `agent.run()` submits the task and polls until execution stops or needs input.
3. Server extracts downloadable media from `response.artifacts[].files[]`
   (`media_type` tells image vs video) and returns `{ text, media, conversationId }`.
4. UI renders text + media cards, saves the chat, stores `conversationId` for follow-ups.

Key choices I can defend:

- **Server proxy, not browser key** — fal docs require keeping the key server-side;
  a browser-exposed key would let anyone spend your credits.
- **`agent.run()` over streaming for V1** — simpler, reliable; `agent.stream()` progress
  snapshots are the first V2 upgrade. Trade-off: no partial progress, mitigated by the
  typing indicator.
- **localStorage history over a database** — zero-setup for a prototype; no auth needed
  to evaluate. Trade-off: history is per-device (see V2).
- **Demo fallback instead of a broken app** — reviewers without a key still see the
  complete UX; placeholders are explicitly badged so nothing is faked.

## Version 2 (next, in priority order)

1. **Streaming progress** (`agent.stream()`) — show plan/tool steps live; biggest trust win.
2. **Clarification & approval UI** — render `pending_inputs` questions/approvals and
   answer via `responses.answer()`; the API already returns them.
3. **Accounts + cloud history** — auth + DB so creations sync across devices.
4. **URL attach & video upload edit** — brief mentions URLs; V1 covers photo attach.
5. **Gallery / variations** — grid of all generations, regenerate/variation actions.
6. **Cost guardrails** — per-user rate limits and credit display before generation.

## Notes

- fal Agent SDK is alpha; pinned to `@fal-ai/client@1.11.0-alpha.4` per fal docs.
- Create the key with the **AGENT** permission preset; generation incurs fal charges.
- AI coding tools were used, as allowed; every part above is explainable in review.
