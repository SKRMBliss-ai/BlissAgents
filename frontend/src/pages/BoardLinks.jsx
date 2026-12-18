import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';

const KINDS = {
  'notebooklm.google.com': 'NotebookLM',
  'chatgpt.com': 'ChatGPT',
  'chat.openai.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'docs.google.com': 'Google Drive',
  'drive.google.com': 'Google Drive',
};

const kindOf = (url) => {
  try { return KINDS[new URL(url).hostname] || new URL(url).hostname; } catch { return 'Link'; }
};

// Any number of reference links kept with a board (NotebookLM, ChatGPT, Claude, Google Drive…).
function BoardLinks({ api, board, me, field, button }) {
  const [links, setLinks] = useState([]);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const request = useCallback(async (path, options) => {
    const res = await fetch(`${api}${path}`, options).catch(() => null);
    const body = res && await res.json().catch(() => null);
    if (!res?.ok || body === null) {
      throw new Error(body?.error || 'Links are not available yet. The backend may still need to be updated.');
    }
    return body;
  }, [api]);

  const load = useCallback(
    () => request(`/links?board=${encodeURIComponent(board)}`)
      .then(list => { setLinks(list); setError(''); })
      .catch(e => setError(e.message)),
    [request, board],
  );

  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    try {
      await request('/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ board, url, title, createdBy: me }),
      });
      setUrl('');
      setTitle('');
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const remove = async (link) => {
    if (!window.confirm(`Remove the link "${link.title || link.url}"?`)) return;
    try {
      await request(`/links/${link.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-gray-800 bg-gray-950/60 p-4">
      <h2 className="text-sm font-bold">Links</h2>
      {links.length > 0 && (
        <ul className="divide-y divide-gray-800">
          {links.map(link => (
            <li key={link.id} className="flex items-center gap-3 py-2">
              <span className="shrink-0 rounded-full bg-purple-500/20 px-2 text-xs text-purple-200">{kindOf(link.url)}</span>
              <a href={link.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm text-purple-300 underline">
                {link.title || link.url} <ExternalLink className="inline h-3 w-3" />
              </a>
              <button type="button" aria-label="Remove link" className="shrink-0 text-gray-500 hover:text-red-400" onClick={() => remove(link)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input aria-label="Link address" type="url" className={`${field} min-w-48 flex-1`} value={url} onChange={e => setUrl(e.target.value)}
          placeholder="Paste a NotebookLM, ChatGPT, Claude or Google Drive link" />
        <input aria-label="Link name" className={field} placeholder="Name (optional)" value={title} onChange={e => setTitle(e.target.value)} />
        <button className={button} disabled={busy}><Plus className="h-4 w-4" />Add link</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </section>
  );
}

export default BoardLinks;
