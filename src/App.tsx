import { useEffect, useRef, useState } from 'react';

type Media = { kind: 'image' | 'video'; url: string; mime?: string };
type Msg = { id: string; role: 'user' | 'assistant'; text: string; media?: Media[]; demo?: boolean; attachment?: string };
type Chat = { id: string; title: string; messages: Msg[]; conversationId?: string; updatedAt: number };
type Mode = 'auto' | 'image' | 'video';

const KEY = 'gostudio-chats-v1';
const SUGGESTIONS = [
  'A Diwali poster for a chai brand, warm lights, Hindi headline space',
  'Animate a monsoon street in Ranchi, cinematic video',
  'Product photo of sneakers floating over a neon background',
  'Make a 5-second reel of a sunrise over mountains',
];
const uid = () => Math.random().toString(36).slice(2, 10);
const load = (): Chat[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };

export default function App() {
  const [chats, setChats] = useState<Chat[]>(load);
  const [activeId, setActiveId] = useState<string | null>(chats[0]?.id ?? null);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>('auto');
  const [attachment, setAttachment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<boolean | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const active = chats.find(c => c.id === activeId) || null;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(chats)); }, [chats]);
  useEffect(() => { fetch('/api/health').then(r => r.json()).then(d => setLive(d.live)).catch(() => setLive(false)); }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [active?.messages.length, busy]);

  function newChat() { const c: Chat = { id: uid(), title: 'New creation', messages: [], updatedAt: Date.now() }; setChats(p => [c, ...p]); setActiveId(c.id); setSidebar(false); }
  function patch(id: string, fn: (c: Chat) => Chat) { setChats(p => p.map(c => c.id === id ? fn(c) : c)); }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader(); r.onload = () => setAttachment(String(r.result)); r.readAsDataURL(f);
  }

  async function send(text = input) {
    const prompt = text.trim();
    if ((!prompt && !attachment) || busy) return;
    let chat = active;
    if (!chat) { chat = { id: uid(), title: prompt.slice(0, 42) || 'Photo edit', messages: [], updatedAt: Date.now() }; setChats(p => [chat!, ...p]); setActiveId(chat.id); }
    const chatId = chat.id, conv = chat.conversationId, img = attachment;
    patch(chatId, c => ({ ...c, title: c.messages.length ? c.title : (prompt.slice(0, 42) || 'Photo edit'), updatedAt: Date.now(), messages: [...c.messages, { id: uid(), role: 'user', text: prompt || 'Edit this photo', attachment: img || undefined }] }));
    setInput(''); setAttachment(null); setBusy(true);
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, mode, imageDataUrl: img, conversationId: conv }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Request failed');
      patch(chatId, c => ({ ...c, conversationId: d.conversationId || c.conversationId, messages: [...c.messages, { id: uid(), role: 'assistant', text: d.text, media: d.media, demo: d.demo }] }));
    } catch (err) {
      patch(chatId, c => ({ ...c, messages: [...c.messages, { id: uid(), role: 'assistant', text: `⚠️ ${err instanceof Error ? err.message : 'Something went wrong. Try again.'}` }] }));
    } finally { setBusy(false); }
  }

  return (
    <div className="layout">
      <aside className={sidebar ? 'sidebar open' : 'sidebar'}>
        <div className="brand">✦ GoStudio<span>Creative Agent</span></div>
        <button className="new" onClick={newChat}>+ New creation</button>
        <div className="history">
          {chats.map(c => (
            <button key={c.id} className={c.id === activeId ? 'hist active' : 'hist'} onClick={() => { setActiveId(c.id); setSidebar(false); }}>
              {c.title}<small>{new Date(c.updatedAt).toLocaleDateString()}</small>
            </button>
          ))}
          {!chats.length && <p className="muted">Your creations will appear here.</p>}
        </div>
        <div className={live ? 'badge live' : 'badge'}>{live === null ? 'Checking…' : live ? '● Live — fal Agent connected' : '● Demo mode — add FAL_KEY'}</div>
      </aside>
      {sidebar && <div className="scrim" onClick={() => setSidebar(false)} />}

      <main>
        <header>
          <button className="icon menu" onClick={() => setSidebar(true)} aria-label="History">☰</button>
          <div className="head-title"><strong>AI Creative Agent</strong><span>Describe it. The agent creates or edits image & video.</span></div>
          <button className="new-pill" onClick={newChat}>+ New</button>
        </header>

        <section className="thread">
          {!active?.messages.length && (
            <div className="hero">
              <h1>What shall we create today?</h1>
              <p>Type an idea, or attach a photo and tell the agent how to edit it.</p>
              <div className="chips">{SUGGESTIONS.map(s => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
            </div>
          )}
          {active?.messages.map(m => (
            <div key={m.id} className={`row ${m.role}`}>
              <div className="bubble">
                {m.attachment && <img className="attach" src={m.attachment} alt="Attached" />}
                <p>{m.text}</p>
                {m.demo && <span className="demo">DEMO placeholder</span>}
                {m.media?.map((md, i) => (
                  <figure key={i}>
                    {md.kind === 'video' ? <video src={md.url} controls playsInline /> : <img src={md.url} alt="Generated result" loading="lazy" />}
                    <figcaption>
                      <a href={md.url} download target="_blank" rel="noreferrer">Download</a>
                      {md.kind === 'image' && <button onClick={() => { setAttachment(md.url); setInput('Edit this: '); }}>Edit this</button>}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
          {busy && <div className="row assistant"><div className="bubble typing"><span /><span /><span /> Agent is creating…</div></div>}
          <div ref={bottomRef} />
        </section>

        <footer>
          {attachment && <div className="preview"><img src={attachment} alt="" /><button onClick={() => setAttachment(null)}>✕ Remove photo</button></div>}
          <div className="modes">
            {(['auto', 'image', 'video'] as Mode[]).map(m => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'auto' ? '✦ Auto' : m === 'image' ? 'Image' : 'Video'}</button>)}
          </div>
          <div className="composer">
            <button className="icon" onClick={() => fileRef.current?.click()} aria-label="Attach photo">＋</button>
            <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={onFile} />
            <textarea value={input} rows={1} placeholder="Describe image or video…"
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <button className="send" disabled={busy || (!input.trim() && !attachment)} onClick={() => send()}>↑</button>
          </div>
          <small className="foot-note">Powered by fal Agent SDK · Generation may cost fal credits</small>
        </footer>
      </main>
    </div>
  );
}
