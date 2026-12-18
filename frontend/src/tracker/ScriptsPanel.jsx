import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { field, button, quiet, danger } from './ui';

const STATUSES = ['Draft', 'In review', 'Final'];
const STATUS_STYLE = { Draft: 'bg-gray-700 text-white', 'In review': 'bg-rose-400 text-gray-950', Final: 'bg-emerald-400 text-gray-950' };

const call = async (api, method, path, body) => {
  const res = await fetch(`${api}${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'That change was not saved. Please try again.'), { data });
  return data;
};

function ScriptEditor({ script, people, me, onSave, onDelete, onMakeTask, onClose, tasks }) {
  const [draft, setDraft] = useState({ title: script.title, status: script.status, docLink: script.docLink || '', body: script.body || '' });
  const [assignee, setAssignee] = useState(me);
  const [taskTitle, setTaskTitle] = useState(`Record: ${script.title}`);
  const dirty = draft.title !== script.title || draft.status !== script.status || draft.docLink !== (script.docLink || '') || draft.body !== (script.body || '');
  const set = (k) => (e) => setDraft(d => ({ ...d, [k]: e.target.value }));

  return (
    <div className="space-y-3 rounded-2xl border border-gray-800 bg-gray-900 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Script title" className={`${field} flex-1 min-w-48 font-semibold`} value={draft.title} onChange={set('title')} />
        <select aria-label="Script status" className={`${field} ${STATUS_STYLE[draft.status]}`} value={draft.status} onChange={set('status')}>
          {STATUSES.map(s => <option key={s} className="bg-gray-950 text-white">{s}</option>)}
        </select>
        <button type="button" className={quiet} onClick={() => (!dirty || window.confirm('Close without saving your changes?')) && onClose()}>Close</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Script document link" type="url" className={`${field} flex-1 min-w-48`} placeholder="Google Doc for this script (optional)"
          value={draft.docLink} onChange={set('docLink')} />
        {script.docLink && <a className={quiet} href={script.docLink} target="_blank" rel="noreferrer noopener">Open doc <ExternalLink className="inline h-3 w-3" /></a>}
      </div>
      <textarea aria-label="Script text" rows={14} className={`${field} w-full font-mono leading-relaxed`} placeholder="Write or paste the script here"
        value={draft.body} onChange={set('body')} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={button} disabled={!dirty || !draft.title.trim()} onClick={() => onSave(draft)}>Save script</button>
        <span className="text-xs text-gray-500">{dirty ? 'Unsaved changes' : `Saved${script.updatedBy ? ` by ${script.updatedBy}` : ''} ${new Date(script.updatedAt).toLocaleString()}`}</span>
        <button type="button" className={`${danger} ml-auto`} onClick={onDelete}>Delete script</button>
      </div>

      <div className="space-y-2 border-t border-gray-800 pt-3">
        <h4 className="text-sm font-semibold">Tasks for this script</h4>
        {tasks.length > 0 && (
          <ul className="text-sm text-gray-300">
            {tasks.map(t => <li key={t.id}>• {t.title} <span className="text-gray-500">({t.assignee || 'Unassigned'}, {t.status})</span></li>)}
          </ul>
        )}
        <form className="flex flex-wrap gap-2" onSubmit={async e => { e.preventDefault(); if (taskTitle.trim()) await onMakeTask({ title: taskTitle.trim(), assignee }); }}>
          <input aria-label="New task for this script" className={`${field} flex-1 min-w-48`} value={taskTitle} onChange={e => setTaskTitle(e.target.value)} />
          <select aria-label="Give the task to" className={field} value={assignee} onChange={e => setAssignee(e.target.value)}>
            {people.map(p => <option key={p}>{p}</option>)}
          </select>
          <button className={button}>Add task for today</button>
        </form>
      </div>
    </div>
  );
}

// Scripts kept with a project. Each can have tasks (record, edit…) that show up in the task lists.
function ScriptsPanel({ project, api, people, me, today, tasks, send }) {
  const [scripts, setScripts] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const base = `/projects/${project.id}/scripts`;

  const load = useCallback(async () => {
    try { setScripts(await call(api, 'GET', base)); setError(''); } catch (e) { setError(e.message); }
  }, [api, base]);
  useEffect(() => {
    let live = true;
    call(api, 'GET', base).then(d => live && setScripts(d), e => live && setError(e.message));
    return () => { live = false; };
  }, [api, base]);

  const run = async (work) => {
    try { const out = await work(); await load(); return out; } catch (e) { setError(e.message); await load(); return null; }
  };

  const open = scripts?.find(s => s.id === openId);

  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={async e => {
        e.preventDefault();
        if (!title.trim()) return;
        const made = await run(() => call(api, 'POST', base, { title }));
        if (made) { setTitle(''); setOpenId(made.id); }
      }}>
        <input aria-label="New script title" className={`${field} flex-1`} placeholder="New script title, e.g. Day 1: Box breathing" value={title} onChange={e => setTitle(e.target.value)} />
        <button className={button}>Add script</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {scripts === null && <p className="text-sm text-gray-400">Loading scripts…</p>}
      {scripts?.length === 0 && <p className="text-sm text-gray-500">No scripts yet for {project.name}.</p>}

      {open && (
        <ScriptEditor key={`${open.id}-${open.updatedAt}`} script={open} people={people} me={me}
          tasks={tasks.filter(t => t.scriptId === open.id)}
          onClose={() => setOpenId(null)}
          onSave={draft => run(() => call(api, 'PUT', `${base}/${open.id}`, { ...draft, baseUpdatedAt: open.updatedAt }))}
          onDelete={() => window.confirm(`Delete the script "${open.title}"? Its tasks are kept.`)
            && run(async () => { await call(api, 'DELETE', `${base}/${open.id}`); setOpenId(null); })}
          onMakeTask={({ title: t, assignee }) => send('POST', '/ideas', {
            daily: true, title: t, assignee, date: today, createdBy: me, projectId: project.id, scriptId: open.id,
          })} />
      )}

      <ul className="divide-y divide-gray-800 rounded-2xl border border-gray-800">
        {(scripts || []).map(s => (
          <li key={s.id}>
            <button type="button" onClick={() => setOpenId(s.id)}
              className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-900 ${s.id === openId ? 'bg-gray-900' : ''}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{s.title}</span>
                <span className="block truncate text-xs text-gray-500">{(s.body || '').slice(0, 120) || 'Empty'}</span>
              </span>
              {tasks.some(t => t.scriptId === s.id) && <span className="text-xs text-gray-400">{tasks.filter(t => t.scriptId === s.id).length} task(s)</span>}
              <span className={`shrink-0 rounded-full px-2 text-xs ${STATUS_STYLE[s.status]}`}>{s.status}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default ScriptsPanel;
