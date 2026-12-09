import React, { useState } from 'react';

const API = import.meta.env.PROD ? '/api/scripts' : 'http://localhost:3001/api/scripts';
const TRACKER = import.meta.env.PROD ? '/api/tracker' : 'http://localhost:3001/api/tracker';
const CHUNK = 12000;
const MAX_CHUNKS = 6; // about 70,000 characters, a few chapters
const STUDIOS = ['Soulful Mind Studio', 'Soulful Breath Studio'];
const WORDS_PER_MINUTE = 140;

const field = 'rounded-lg bg-gray-950 border border-gray-700 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-400';
const button = 'rounded-lg bg-purple-500 hover:bg-purple-600 px-4 py-2 text-sm font-semibold disabled:opacity-50';

const post = async (path, body) => {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
};

// Cuts long text into pieces on paragraph breaks.
const chunkText = (text) => {
  const chunks = [];
  let current = '';
  for (const paragraph of text.split(/\n{2,}/)) {
    if (current && current.length + paragraph.length > CHUNK) { chunks.push(current); current = ''; }
    current += (current ? '\n\n' : '') + paragraph;
    while (current.length > CHUNK * 1.4) { chunks.push(current.slice(0, CHUNK)); current = current.slice(CHUNK); }
  }
  if (current.trim()) chunks.push(current);
  return chunks;
};

// Reads the pages of a PDF in the browser; the file never leaves this computer.
const openPdf = async (file) => {
  const pdfjs = await import('pdfjs-dist');
  const { default: worker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  return {
    pages: pdf.numPages,
    text: async (from, to) => {
      const out = [];
      for (let n = from; n <= to; n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        out.push(content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' '));
      }
      return out.join('\n\n');
    },
  };
};

function ScriptStudio({ me }) {
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [voice, setVoice] = useState('male');
  const [source, setSource] = useState('');
  const [pdf, setPdf] = useState(null);
  const [range, setRange] = useState({ from: 1, to: 1 });
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [studio, setStudio] = useState(STUDIOS[0]);
  const [note, setNote] = useState('');
  const busy = Boolean(status);

  const loadFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      if (/\.pdf$/i.test(file.name)) {
        setStatus('Opening the PDF…');
        const opened = await openPdf(file);
        setPdf(opened);
        setRange({ from: 1, to: Math.min(opened.pages, 30) });
      } else {
        setPdf(null);
        setSource(await file.text());
      }
    } catch {
      setError('That file could not be read. Try pasting the text instead.');
    }
    setStatus('');
  };

  const useRange = async () => {
    setError('');
    setStatus('Reading the pages…');
    try {
      const from = Math.max(1, Math.min(range.from, pdf.pages));
      const to = Math.max(from, Math.min(range.to, pdf.pages));
      setSource(await pdf.text(from, to));
    } catch {
      setError('Those pages could not be read.');
    }
    setStatus('');
  };

  const generate = async () => {
    setError('');
    setResult(null);
    setNote('');
    try {
      const text = source.trim();
      if (text.length < 300) throw new Error('Add course details, notes or book text first (at least a few paragraphs).');
      let notes = text;
      if (text.length > CHUNK) {
        const chunks = chunkText(text);
        if (chunks.length > MAX_CHUNKS) throw new Error('That is a lot of text. Use a few chapters at a time, about 70,000 characters.');
        const gathered = [];
        for (let i = 0; i < chunks.length; i++) {
          setStatus(`Reading the material… part ${i + 1} of ${chunks.length}`);
          gathered.push((await post('/condense', { chunk: chunks[i], brief })).notes);
        }
        notes = gathered.join('\n\n');
      }
      setStatus('Planning the script…');
      const { outline } = await post('/outline', { notes, brief, minutes, title, voice });
      const written = [];
      for (let i = 0; i < outline.sections.length; i++) {
        setStatus(`Writing section ${i + 1} of ${outline.sections.length}: ${outline.sections[i].name}`);
        const previous = written.join('\n\n').slice(-1200);
        written.push((await post('/section', { outline, index: i, previous })).text);
      }
      const voiceLine = voice === 'female'
        ? 'Calm, warm, thoughtful female narration.'
        : 'Calm, warm, thoughtful male narration.';
      const header = `[VOICE INSTRUCTIONS: ${voiceLine} Speak naturally, like a wise friend sitting beside the listener. A slightly slow pace. Pause briefly after reflective lines and longer between sections. Sound relaxed and reassuring, never dramatic, never whispering. Let the important sentences breathe.]`;
      setResult({ title: outline.title, subtitle: outline.subtitle, altTitles: outline.altTitles || [], text: `${header}\n\n${written.join('\n\n---\n\n')}\n` });
    } catch (e) {
      setError(e.message);
    }
    setStatus('');
  };

  const words = result ? (result.text.match(/\S+/g) || []).length : 0;
  const copy = () => navigator.clipboard.writeText(result.text).then(() => setNote('Copied.'));
  const download = () => {
    const url = URL.createObjectURL(new Blob([`# ${result.title}\n\n${result.text}`], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${result.title.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'script'}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const addToTracker = async () => {
    setNote('');
    try {
      const res = await fetch(`${TRACKER}/ideas`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: result.title, studio, script: result.text, createdBy: me }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      setNote(`Added to ${studio} as a new video.`);
    } catch (e) {
      setNote(e.message || 'It could not be added. The script may be over 20,000 characters.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Script Studio</h1>
        <p className="text-sm text-gray-400">Give it a book, a course outline or your notes. It writes a calm, emotionally powerful script for you to review and record.</p>
      </div>

      <section className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4 space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm text-gray-300">
            <span>Working title (optional)</span>
            <input className={`${field} w-full`} value={title} onChange={e => setTitle(e.target.value)} placeholder="Leave empty and it will suggest one" />
          </label>
          <label className="space-y-1 text-sm text-gray-300">
            <span>What should this script focus on? (optional)</span>
            <input className={`${field} w-full`} value={brief} onChange={e => setBrief(e.target.value)} placeholder="For example: chapter 2, why we hold on to pain" />
          </label>
        </div>

        <div className="space-y-2">
          <span className="text-sm text-gray-300">The material</span>
          <textarea rows={10} className={`${field} w-full`} value={source} onChange={e => setSource(e.target.value)}
            placeholder="Paste course details, a chapter, or your notes here, or upload a file below." />
          <div className="flex flex-wrap items-center gap-3 text-sm text-gray-300">
            <label className="space-y-1">
              <span className="block text-xs text-gray-400">Upload a PDF, .txt or .md file</span>
              <input type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" onChange={loadFile} disabled={busy} className="block text-sm" />
            </label>
            {pdf && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-gray-400">From page
                  <input type="number" min={1} max={pdf.pages} className={`${field} block w-24`} value={range.from} onChange={e => setRange({ ...range, from: Number(e.target.value) })} />
                </label>
                <label className="text-xs text-gray-400">To page
                  <input type="number" min={1} max={pdf.pages} className={`${field} block w-24`} value={range.to} onChange={e => setRange({ ...range, to: Number(e.target.value) })} />
                </label>
                <button type="button" className={button} disabled={busy} onClick={useRange}>Use these pages</button>
                <span className="text-xs text-gray-500">The PDF has {pdf.pages} pages. Choose a chapter or two at a time.</span>
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500">
            {source.length.toLocaleString()} characters. Up to about 70,000 at once. The text is sent to our AI service to write the script, and the script is written in new words, not copied from the book.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="text-sm text-gray-300">
            <span className="block text-xs text-gray-400">Length: {minutes} minutes</span>
            <input type="range" min={10} max={20} value={minutes} onChange={e => setMinutes(Number(e.target.value))} />
          </label>
          <label className="text-sm text-gray-300">
            <span className="block text-xs text-gray-400">Narrator</span>
            <select className={field} value={voice} onChange={e => setVoice(e.target.value)}>
              <option value="male">Male voice</option>
              <option value="female">Female voice</option>
            </select>
          </label>
          <button type="button" className={button} disabled={busy} onClick={generate}>{busy ? 'Working…' : 'Write the script'}</button>
        </div>
        {status && <p role="status" className="text-sm text-amber-300">{status}</p>}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      </section>

      {result && (
        <section className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4 space-y-3">
          <div>
            <input aria-label="Title" className={`${field} w-full text-lg font-bold`} value={result.title} onChange={e => setResult({ ...result, title: e.target.value })} />
            {result.subtitle && <p className="mt-1 text-sm text-gray-300">{result.subtitle}</p>}
            {result.altTitles.length > 0 && <p className="mt-1 text-xs text-gray-500">Other titles: {result.altTitles.join(' · ')}</p>}
          </div>
          <p className="text-xs text-gray-400">{words.toLocaleString()} words, about {Math.round(words / WORDS_PER_MINUTE)} minutes at a calm pace. Read it through and edit anything below.</p>
          <textarea aria-label="Script" rows={26} className={`${field} w-full leading-7`} value={result.text} onChange={e => setResult({ ...result, text: e.target.value })} />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={button} onClick={copy}>Copy script</button>
            <button type="button" className={button} onClick={download}>Download</button>
            <span className="text-sm text-gray-500">or</span>
            <select aria-label="Studio" className={field} value={studio} onChange={e => setStudio(e.target.value)}>
              {STUDIOS.map(s => <option key={s}>{s}</option>)}
            </select>
            <button type="button" className={button} onClick={addToTracker}>Add to tracker</button>
            {note && <span role="status" className="text-sm text-emerald-300">{note}</span>}
          </div>
        </section>
      )}
    </div>
  );
}

export default ScriptStudio;
