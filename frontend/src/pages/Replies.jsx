import React, { useEffect, useState } from 'react';

const API = '/api/outreach/replies';

const Reply = ({ item, onSent }) => {
  const { reply } = item;
  const [subject, setSubject] = useState(/^re:/i.test(reply.subject) ? reply.subject : `Re: ${reply.subject}`);
  const [body, setBody] = useState(reply.draft || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    if (!window.confirm(`Send this reply to ${item.email}?`)) return;
    setBusy(true);
    setError('');
    const res = await fetch(`${API}/${item.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject, body }) });
    setBusy(false);
    if (res.ok) onSent();
    else setError((await res.json().catch(() => ({}))).error || 'Could not send');
  };

  return (
    <div className="rounded-2xl border border-gray-700 bg-gray-800/60 p-4 space-y-3">
      <div>
        <div className="font-bold">{item.businessName}</div>
        <div className="text-xs text-gray-400">{item.email} · {new Date(reply.date).toLocaleString()}</div>
      </div>
      <p className="whitespace-pre-wrap text-sm text-gray-200 bg-gray-900/60 rounded-xl p-3">{reply.text}</p>
      {reply.repliedAt ? (
        <div className="text-sm text-emerald-300">Answered {new Date(reply.repliedAt).toLocaleString()}</div>
      ) : (
        <>
          <input value={subject} onChange={e => setSubject(e.target.value)} aria-label="Subject" className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-sm" />
          <textarea value={body} onChange={e => setBody(e.target.value)} aria-label="Your reply" rows={8} className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-sm" />
          <button onClick={send} disabled={busy || !body.trim()} className="px-4 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-sm font-bold">
            {busy ? 'Sending…' : 'Send reply'}
          </button>
          {error && <div className="text-sm text-red-300">{error}</div>}
        </>
      )}
    </div>
  );
};

export default function Replies() {
  const [items, setItems] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => fetch(API).then(r => (r.ok ? r.json() : [])).then(setItems);
  useEffect(() => { load(); }, []);

  const check = async () => {
    setBusy(true);
    setMessage('');
    const res = await fetch(`${API}/check`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setMessage(res.ok ? `${data.found} new` : data.error || 'Could not check the mailbox');
    setBusy(false);
    load();
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-extrabold flex-1">Replies</h1>
        <span className="text-sm text-gray-400">{message}</span>
        <button onClick={check} disabled={busy} className="px-4 py-2 rounded-xl bg-purple-600 disabled:opacity-50 text-sm font-bold">
          {busy ? 'Checking…' : 'Check inbox'}
        </button>
      </div>
      {!items.length && <p className="text-gray-400 text-sm">No replies yet. Press Check inbox.</p>}
      {items.map(item => <Reply key={`${item.id}-${item.reply.messageId}`} item={item} onSent={load} />)}
    </div>
  );
}
