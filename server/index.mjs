import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFalClient } from '@fal-ai/client';

dotenv.config();
const app = express();
const PORT = process.env.PORT || 8787;
app.use(cors());
app.use(express.json({ limit: '15mb' })); // uploaded photo arrives as a data URL

const falKey = process.env.FAL_KEY?.trim();
const fal = falKey ? createFalClient({ credentials: falKey }) : null;

// Turn "data:image/png;base64,...." into a Blob fal storage can upload.
function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const mime = /data:(.*?);base64/.exec(head)?.[1] || 'image/png';
  return new Blob([Buffer.from(body, 'base64')], { type: mime });
}

// Pull downloadable media out of an Agent response's artifacts.
function extractMedia(response) {
  const media = [];
  for (const artifact of response.artifacts || []) {
    for (const file of artifact.files || []) {
      if (!file.url) continue;
      const kind = artifact.media_type || (file.mime_type?.startsWith('video') ? 'video' : 'image');
      media.push({ kind, url: file.url, mime: file.mime_type });
    }
  }
  return media;
}

// Demo mode (no FAL_KEY): clearly-labelled placeholder so the UI is testable
// end-to-end without spending fal credits. Never presented as real output.
function demoResult(prompt, mode, hasImage) {
  const seed = encodeURIComponent(prompt.slice(0, 40) || 'gostudio');
  const wantsVideo = mode === 'video' || /\b(video|animate|animation|reel|clip)\b/i.test(prompt);
  const media = wantsVideo
    ? [{ kind: 'video', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4', mime: 'video/mp4' }]
    : [{ kind: 'image', url: `https://picsum.photos/seed/${seed}/1024/1024`, mime: 'image/jpeg' }];
  return {
    demo: true,
    text: `Demo mode (no FAL_KEY set) — this is a placeholder ${wantsVideo ? 'video' : 'image'}, not a real generation.${hasImage ? ' Your uploaded photo would be sent to the agent for editing in live mode.' : ''} Add FAL_KEY to .env to generate for real.`,
    media,
    status: 'completed',
  };
}

// fal Agent alpha quirk (verified live 2026-12-23): a completed generation
// returns the operation and its artifact with the SAME id, and the SDK's
// validator then throws "Invalid or duplicate Agent output item identity"
// even though the generation succeeded. Recover by reading the raw response
// snapshot directly and deriving the same view the SDK would have returned.
function rawView(r) {
  const pending = new Set(r.fal?.pending_input_ids || []);
  return {
    id: r.id,
    status: r.status,
    output_text: (r.output || [])
      .filter((i) => i.type === 'message')
      .flatMap((i) => i.content || [])
      .filter((p) => p.type === 'output_text')
      .map((p) => p.text)
      .join(''),
    artifacts: (r.output || []).filter((i) => i.type === 'fal.artifact'),
    pending_inputs: (r.output || []).filter((i) => pending.has(i.id)),
    error: r.error || null,
    fal: r.fal,
  };
}

async function rawRetrieve(id) {
  const res = await fetch(`https://fal.ai/api/agent-v2/sdk/responses/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Key ${falKey}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`fal Agent retrieve failed (${res.status})`);
  return rawView(await res.json());
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Run the agent to a stopped state. Cost approvals are auto-approved: the
// user already pressed generate, so asking again in a second UI adds nothing
// for this prototype (a confirm-before-spend toggle is a V2 item).
// Clarification questions are returned to the UI as pendingInputs.
async function runAgent(content, conversationId) {
  let response;
  try {
    response = await fal.agent.run(
      { input: [{ role: 'user', content }], ...(conversationId ? { conversation: conversationId } : {}) },
      { timeoutMs: 240000, pollIntervalMs: 3000 },
    );
  } catch (err) {
    if (!/duplicate Agent output item/.test(err?.message || '') || !err?.responseId) throw err;
    response = await rawRetrieve(err.responseId);
  }
  for (let i = 0; i < 5; i++) {
    const approval = (response.pending_inputs || []).find((p) => p.kind === 'approval');
    if (!approval) break;
    try {
      response = await fal.agent.responses.answer(
        response.id,
        { input_request_id: approval.id, answer: { kind: 'approval', decision: 'approve' } },
        { timeoutMs: 60000 },
      );
      response = await fal.agent.responses.wait(response.id, { timeoutMs: 240000, pollIntervalMs: 3000 });
    } catch (err) {
      if (!/duplicate Agent output item/.test(err?.message || '')) throw err;
      // Poll the raw snapshot until it stops (see rawView note above).
      for (let j = 0; j < 80; j++) {
        response = await rawRetrieve(response.id);
        if (['completed', 'incomplete', 'failed', 'cancelled'].includes(response.status)
          || response.fal?.phase === 'waiting_for_input') break;
        await sleep(3000);
      }
    }
  }
  return response;
}

app.get('/api/health', (_req, res) => res.json({ ok: true, live: Boolean(fal) }));

app.post('/api/chat', async (req, res) => {
  const { prompt, mode = 'auto', imageDataUrl, conversationId } = req.body || {};
  if (!prompt?.trim() && !imageDataUrl) return res.status(400).json({ error: 'Write a prompt or attach a photo first.' });
  const text = prompt?.trim() || 'Edit this image creatively and return the result.';
  if (!fal) return res.json(demoResult(text, mode, Boolean(imageDataUrl)));

  try {
    const content = [{ type: 'input_text', text: mode === 'auto' ? text : `Create a ${mode}. ${text}` }];
    if (imageDataUrl) {
      const uploadedUrl = await fal.storage.upload(dataUrlToBlob(imageDataUrl));
      content.push({ type: 'input_image', image_url: uploadedUrl });
    }
    const response = await runAgent(content, conversationId);
    res.json({
      demo: false,
      text: response.output_text || 'Done — here is your result.',
      media: extractMedia(response),
      status: response.status,
      conversationId: response.fal?.conversation_id,
      pendingInputs: response.pending_inputs || [],
      error: response.error || null,
    });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: err?.message || 'fal Agent request failed. Check FAL_KEY (AGENT preset) and credits.' });
  }
});

// Serve the built frontend in production (single-service hosts). On Vercel
// the static build is served by the platform and /api is routed to
// api/index.mjs, which imports this app without listening.
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
app.use(express.static(dist));
app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));

export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`GoStudio agent server on http://localhost:${PORT} (${fal ? 'LIVE fal mode' : 'DEMO mode — no FAL_KEY'})`));
}
