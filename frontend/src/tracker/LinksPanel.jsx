import { useState } from 'react';
import { ExternalLink, Pin, Trash2 } from 'lucide-react';
import { field, button, quiet, danger } from './ui';

const TYPE_STYLE = {
  'Google Doc': 'bg-sky-500/20 text-sky-300',
  'Google Sheet': 'bg-emerald-500/20 text-emerald-300',
  'Google Slides': 'bg-amber-500/20 text-amber-300',
  'Google Drive': 'bg-yellow-500/20 text-yellow-200',
  NotebookLM: 'bg-purple-500/20 text-purple-300',
  YouTube: 'bg-red-500/20 text-red-300',
  Claude: 'bg-orange-500/20 text-orange-300',
  Link: 'bg-gray-700 text-gray-300',
};

function LinkEditor({ link, onSave, onCancel }) {
  const [title, setTitle] = useState(link.title);
  const [url, setUrl] = useState(link.url);
  const [note, setNote] = useState(link.note || '');
  return (
    <form className="space-y-2" onSubmit={async e => { e.preventDefault(); if (await onSave({ title, url, note })) onCancel(); }}>
      <input aria-label="Link title" className={`${field} w-full`} value={title} onChange={e => setTitle(e.target.value)} />
      <input aria-label="Link address" type="url" className={`${field} w-full`} value={url} onChange={e => setUrl(e.target.value)} />
      <input aria-label="Note" className={`${field} w-full`} placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} />
      <div className="flex gap-3"><button className={button}>Save</button><button type="button" className={quiet} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

// Google Docs, NotebookLM notebooks, Drive folders and any other references for a project.
function LinksPanel({ project, send }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(null);
  const base = `/projects/${project.id}/links`;
  const links = [...(project.links || [])].sort((a, b) => (b.pinned === true) - (a.pinned === true));

  const add = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    if (await send('POST', base, { url: url.trim(), title })) { setUrl(''); setTitle(''); }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input aria-label="New link address" type="url" required className={`${field} min-w-64 flex-[2]`}
          placeholder="Paste a Google Doc, NotebookLM or any https:// link" value={url} onChange={e => setUrl(e.target.value)} />
        <input aria-label="New link title" className={`${field} min-w-40 flex-1`} placeholder="Title (optional)" value={title} onChange={e => setTitle(e.target.value)} />
        <button className={button}>Add link</button>
      </form>

      {links.length === 0 && <p className="text-sm text-gray-500">No links yet. Add the project's Google Docs, NotebookLM notebook or Drive folder above.</p>}

      <ul className="grid gap-3 md:grid-cols-2">
        {links.map(link => (
          <li key={link.id} className={`rounded-xl border bg-gray-900 p-3 ${link.pinned ? 'border-purple-500/60' : 'border-gray-800'}`}>
            {editing === link.id ? (
              <LinkEditor link={link} onCancel={() => setEditing(null)} onSave={patch => send('PUT', `${base}/${link.id}`, patch)} />
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <a href={link.url} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 font-semibold hover:text-purple-200">
                    <span className="flex items-center gap-1.5"><span className="truncate">{link.title}</span><ExternalLink className="h-3.5 w-3.5 shrink-0 text-gray-500" /></span>
                  </a>
                  <span className={`shrink-0 rounded-full px-2 text-xs ${TYPE_STYLE[link.type] || TYPE_STYLE.Link}`}>{link.type}</span>
                </div>
                {link.note && <p className="mt-1 text-sm text-gray-400">{link.note}</p>}
                <p className="mt-1 truncate text-xs text-gray-600">{link.url}</p>
                <div className="mt-2 flex gap-3">
                  <button type="button" className={quiet} aria-pressed={Boolean(link.pinned)} onClick={() => send('PUT', `${base}/${link.id}`, { pinned: !link.pinned })}>
                    <Pin className="inline h-3 w-3" /> {link.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button type="button" className={quiet} onClick={() => setEditing(link.id)}>Edit</button>
                  <button type="button" className={danger} onClick={() => window.confirm(`Remove the link "${link.title}"?`) && send('DELETE', `${base}/${link.id}`)}>
                    <Trash2 className="inline h-3 w-3" /> Remove
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default LinksPanel;
