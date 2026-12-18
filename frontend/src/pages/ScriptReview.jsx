import { boardLabel } from '../boardLabels';
import React, { useState, useEffect, useRef } from 'react';
import { FormattedScript } from '../scriptFormat';
import ProjectLinks, { driveEmbed } from './ProjectLinks';
import {
  activeReviewers, byUrgency, currentVerdicts, currentVersion, daysWaiting, diff, isOverdue, needsReview, reviewState,
  HANDOFF, OVERDUE_DAYS, REVIEW_PRIORITIES, REVIEW_STYLE,
} from '../review';

const field = 'rounded-lg bg-gray-950 border border-gray-700 px-2.5 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-400';
const button = 'rounded-lg bg-purple-500 hover:bg-purple-600 px-3 py-1.5 text-sm font-semibold disabled:opacity-50';
const panel = 'rounded-2xl border border-gray-800 bg-gray-950/60 p-4 space-y-3';
const VERDICT_TEXT = { Started: 'started reviewing', Approved: 'approved the script', 'Changes requested': 'asked for changes' };
const DIFF_STYLE = { same: 'text-gray-400', added: 'bg-emerald-500/20 text-emerald-200', removed: 'bg-rose-500/20 text-rose-200 line-through' };

const when = (at) => (at ? new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

export function ReviewBadge({ task }) {
  const state = reviewState(task);
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${REVIEW_STYLE[state]}`}>{state}</span>;
}

const PRIORITY_STYLE = {
  'Review first': 'border-red-400 text-red-300',
  Normal: 'border-gray-700 text-gray-300',
  'Can wait': 'border-gray-800 text-gray-500',
};

export function ReviewPriority({ task, onChange }) {
  const value = task.reviewPriority || 'Normal';
  return (
    <select aria-label="Review priority" value={value} onChange={e => onChange(e.target.value)}
      className={`rounded-lg border bg-gray-950 px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-400 ${PRIORITY_STYLE[value]}`}>
      {REVIEW_PRIORITIES.map(p => <option key={p} className="bg-gray-950 text-white">{p}</option>)}
    </select>
  );
}

export function OverdueFlag({ task }) {
  if (!isOverdue(task)) return null;
  return (
    <span className="inline-block rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
      ⚠ Important: not reviewed for {daysWaiting(task)} days
    </span>
  );
}

// Scripts nobody has decided on yet, most urgent first.
export function ReviewQueue({ items, onOpen, onPriority }) {
  const waiting = items.filter(i => needsReview(i.task)).sort((a, b) => byUrgency(a.task, b.task));
  const overdue = waiting.filter(i => isOverdue(i.task)).length;
  if (!waiting.length) return null;

  return (
    <section className={`rounded-2xl border bg-gray-950/60 p-4 space-y-3 ${overdue ? 'border-2 border-red-500' : 'border-gray-800'}`}>
      <h2 className="font-bold">Scripts waiting for review ({waiting.length})</h2>
      {overdue > 0 && (
        <p role="alert" className="rounded-lg bg-red-600/20 px-3 py-2 text-sm font-semibold text-red-200">
          ⚠ {overdue} script{overdue > 1 ? 's have' : ' has'} had no review for {OVERDUE_DAYS} days or more.
        </p>
      )}
      <ul className="space-y-2">
        {waiting.map(({ ideaId, task, studio }) => {
          const reviewers = activeReviewers(task);
          const days = daysWaiting(task);
          return (
            <li key={task.id} className={`flex flex-wrap items-center gap-2 rounded-xl border bg-gray-900 p-3 ${isOverdue(task) ? 'border-red-500' : 'border-gray-800'}`}>
              <div className="min-w-48 flex-1">
                <p className="text-sm font-semibold break-words">{task.title}</p>
                <p className="text-xs text-gray-400">
                  {boardLabel(studio)} · waiting {days === 0 ? 'since today' : `${days} day${days > 1 ? 's' : ''}`}
                  {reviewers.length > 0 && <span className="text-amber-300"> · ● {reviewers.join(' and ')} reviewing now</span>}
                </p>
              </div>
              <OverdueFlag task={task} />
              <ReviewBadge task={task} />
              <ReviewPriority task={task} onChange={value => onPriority(ideaId, task.id, value)} />
              <button type="button" className={button} onClick={() => onOpen(ideaId, task.id)}>Review</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Everything anyone has done to the script, newest first.
const activity = (task) => {
  const versions = task.versions || [];
  return [
    ...versions.map((v, i) => ({
      id: v.id, at: v.at, by: v.by,
      text: v.restoredFrom ? `restored the version from ${when(v.restoredFrom)}`
        : v.appliedFrom ? `applied ${v.appliedFrom}’s comment to the script`
          : i === 0 ? 'wrote the script' : 'edited the script',
    })),
    ...(task.reviews || []).map(r => ({ id: r.id, at: r.at, by: r.by, text: VERDICT_TEXT[r.verdict], note: r.note })),
    ...(task.comments || []).flatMap(c => [
      { id: c.id, at: c.at, by: c.by, text: 'commented', note: c.text || `Change “${c.quote}” to “${c.suggestion}”` },
      ...(c.resolved ? [{ id: `${c.id}-done`, at: c.resolved.at, by: c.resolved.by, text: 'reviewed a comment', note: c.text || c.suggestion }] : []),
    ]),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
};

function Versions({ task, onRestore }) {
  const [compare, setCompare] = useState(null);
  const versions = task.versions || [];

  if (versions.length < 2) return <p className="text-sm text-gray-500">No changes yet. Each saved edit will appear here.</p>;

  return (
    <ul className="space-y-3">
      {versions.map((version, i) => ({ version, previous: versions[i - 1] })).reverse().map(({ version, previous }, index) => (
        <li key={version.id} className="space-y-2 rounded-xl border border-gray-800 bg-gray-900 p-3">
          <p className="text-sm">
            <span className="font-semibold">{version.by || 'Earlier text'}</span>
            <span className="text-gray-400"> · {when(version.at)}{index === 0 && ' · current'}{version.restoredFrom && ' · restored'}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {previous && (
              <button type="button" className={field} aria-expanded={compare === version.id} onClick={() => setCompare(compare === version.id ? null : version.id)}>
                {compare === version.id ? 'Hide changes' : 'What changed'}
              </button>
            )}
            {index > 0 && <button type="button" className={field} onClick={() => onRestore(version)}>Restore this version</button>}
          </div>
          {compare === version.id && previous && (
            <div className="space-y-1 text-sm">
              {diff(previous.script, version.script).map((part, n) => <p key={n} className={`rounded px-1 ${DIFF_STYLE[part.type]}`}>{part.text}</p>)}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Handoff({ task, people, onAssign, onMove }) {
  const step = HANDOFF[task.stage];
  if (!step) return <p className="text-sm text-emerald-300">Published. Nothing left to hand on.</p>;
  const unreviewed = needsReview(task);

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold">Now with</span>
      <select aria-label="Person responsible now" className={field} value={task.assignee || ''} onChange={e => onAssign(e.target.value)}>
        <option value="">Nobody</option>
        {people.map(p => <option key={p}>{p}</option>)}
      </select>
      <span className="text-gray-300">to {step.does}.</span>
      <span className="text-gray-400">
        {step.person ? `Next: ${step.person} ${step.then}.` : step.action ? 'Next: the script is reviewed.' : 'This is the last step.'}
      </span>
      <button type="button" className={`${button} ml-auto`}
        onClick={() => (!unreviewed || step.next === 'ScriptReview' || window.confirm('This script has not been reviewed yet. Move it on anyway?')) && onMove(step.next)}>
        {step.action || (step.person ? `Send to ${step.person}` : 'Mark published')}
      </button>
    </div>
  );
}

const FORMATS = [
  ['Heading', '## ', ''],
  ['Bold', '**', '**'],
  ['Italic', '*', '*'],
  ['List', '- ', ''],
];

function Editor({ value, onChange }) {
  const box = useRef(null);
  // Wraps the selected words, or starts the current line for headings and lists.
  const format = (before, after) => {
    const { selectionStart: start, selectionEnd: end } = box.current;
    const from = after ? start : value.lastIndexOf('\n', start - 1) + 1;
    onChange(after
      ? value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end)
      : value.slice(0, from) + before + value.slice(from));
    box.current.focus();
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {FORMATS.map(([label, before, after]) => <button key={label} type="button" className={field} onClick={() => format(before, after)}>{label}</button>)}
      </div>
      <textarea ref={box} aria-label="Script" rows={14} className={`${field} w-full text-base`} value={value} onChange={e => onChange(e.target.value)} />
      <div className="rounded-lg border border-dashed border-gray-700 p-3 space-y-1">
        <p className="text-xs text-gray-500">Preview</p>
        <FormattedScript text={value} />
      </div>
    </>
  );
}

function GoogleDoc({ link }) {
  const src = driveEmbed(link || '');
  if (!src) {
    return <p className="text-sm text-gray-400">Add a Google Docs or Drive link above to work on the document here.</p>;
  }
  return (
    <>
      <iframe title="Script in Google Drive" src={src} className="h-[70vh] w-full rounded-lg border border-gray-700 bg-white" allow="clipboard-read; clipboard-write" />
      <p className="text-xs text-gray-400">
        Edits made here are saved in Google, not in this app’s history or comments. If the document does not load,
        sign in to Google in this browser or <a className="underline" href={link} target="_blank" rel="noreferrer">open it in a new tab</a>.
      </p>
    </>
  );
}

function Comment({ comment: c, version, send, path }) {
  // null means closed; otherwise the new wording being typed.
  const [wording, setWording] = useState(null);
  const url = `${path}/comments/${c.id}`;
  const apply = (replacement) => send('PUT', url, { apply: true, replacement });
  const close = (resolved) => send('PUT', url, { resolved });
  const link = 'text-xs font-semibold text-purple-300';

  return (
    <li className={`space-y-1 rounded-xl border border-gray-800 bg-gray-900 p-3 ${c.resolved ? 'opacity-60' : ''}`}>
      <p className="text-xs text-gray-400">
        <span className="font-semibold text-white">{c.by}</span> · {when(c.at)}{c.versionId !== version && ' · on an earlier version'}
      </p>
      {c.quote && <p className="border-l-2 border-purple-400 pl-2 text-xs text-gray-400 break-words">“{c.quote}”</p>}
      {c.text && <p className="text-sm whitespace-pre-wrap break-words">{c.text}</p>}
      {c.suggestion && <p className="text-sm text-emerald-200 break-words">Change to: “{c.suggestion}”</p>}
      {c.resolved ? (
        <>
          <p className="text-xs text-emerald-300">
            Reviewed by {c.resolved.by} · {when(c.resolved.at)}{c.resolved.applied ? ' · script updated' : ' · no change'}
          </p>
          <button type="button" className={link} onClick={() => close(false)}>Reopen</button>
        </>
      ) : wording !== null ? (
        <div className="space-y-2">
          <textarea aria-label="New wording" rows={3} className={`${field} w-full`} value={wording} onChange={e => setWording(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={button} disabled={wording === c.quote} onClick={() => apply(wording)}>Update script</button>
            <button type="button" className={link} onClick={() => close(true)}>Close without change</button>
            <button type="button" className={link} onClick={() => setWording(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={button}
            onClick={() => (c.suggestion ? apply() : c.quote ? setWording(c.quote) : close(true))}>
            Reviewed
          </button>
          {c.suggestion && <button type="button" className={link} onClick={() => close(true)}>Close without change</button>}
          <span className="text-xs text-gray-500">
            {c.suggestion ? 'Updates the script' : c.quote ? 'Lets you type the change' : 'No words selected, so the script stays as it is'}
          </span>
        </div>
      )}
    </li>
  );
}

function ScriptReview({ task, title, studio, me, people, today, send, path, api, reload, onClose }) {
  const [source, setSource] = useState('Script');
  const [suggestion, setSuggestion] = useState('');
  // null means reading; otherwise the text being edited and the version it started from.
  const [draft, setDraft] = useState(null);
  const [quote, setQuote] = useState('');
  const [comment, setComment] = useState('');
  const [note, setNote] = useState('');
  const [tab, setTab] = useState('Comments');
  const [showResolved, setShowResolved] = useState(false);
  const version = currentVersion(task);
  const reviewers = activeReviewers(task);
  const others = reviewers.filter(name => name !== me);
  const comments = task.comments || [];
  const open = comments.filter(c => !c.resolved);
  const verdicts = currentVerdicts(task);
  const changedMeanwhile = draft !== null && draft.base !== version;

  // Tell others this person is here, and pick up their changes quickly.
  useEffect(() => {
    const presence = (active) => fetch(`${api}${path}/presence`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active }),
    }).catch(() => {});
    const beat = () => { if (!document.hidden) presence(true); };
    presence(true).then(reload);
    const heartbeat = setInterval(beat, 20000);
    const refresh = setInterval(() => { if (!document.hidden) reload(); }, 8000);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(heartbeat);
      clearInterval(refresh);
      document.removeEventListener('visibilitychange', beat);
      presence(false);
    };
  }, [api, path, reload]);

  const review = async (verdict) => {
    if (await send('POST', `${path}/reviews`, { verdict, note, versionId: version })) setNote('');
  };

  const addComment = async (e) => {
    e.preventDefault();
    const change = quote ? suggestion : '';
    if (!comment.trim() && !change.trim()) return;
    if (await send('POST', `${path}/comments`, { text: comment, quote, suggestion: change, versionId: version })) {
      setComment('');
      setSuggestion('');
      setQuote('');
    }
  };

  const save = async (base) => {
    if (await send('PUT', path, { script: draft.text, baseVersion: base })) setDraft(null);
  };

  const restore = (old) => window.confirm(`Go back to the version from ${when(old.at)}? The current text stays in the history.`)
    && send('PUT', path, { restoreVersion: old.id, baseVersion: version });

  const pickQuote = () => {
    const selected = window.getSelection()?.toString().trim();
    if (selected) { setQuote(selected); setTab('Comments'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={field} onClick={onClose}>Back</button>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold break-words">{title}</h2>
          <p className="text-xs text-gray-400">{boardLabel(studio)} · script review</p>
        </div>
        <OverdueFlag task={task} />
        <ReviewBadge task={task} />
        <ReviewPriority task={task} onChange={reviewPriority => send('PUT', path, { reviewPriority })} />
      </div>
      <p role="status" className={`text-sm ${others.length ? 'text-amber-300' : 'text-gray-500'}`}>
        {others.length ? `● ${others.join(' and ')} ${others.length > 1 ? 'are' : 'is'} reviewing this now` : 'Nobody else is reviewing right now.'}
      </p>

      <section className={panel}>
        <Handoff task={task} people={people}
          onAssign={assignee => send('PUT', path, { assignee })}
          onMove={stage => send('PUT', path, { stage, date: today })} />
        <ProjectLinks task={task} onSave={patch => send('PUT', path, patch)} />
      </section>

      <div className="grid gap-4 lg:grid-cols-5 items-start">
        <div className="space-y-4 lg:col-span-3">
          <section className={panel}>
            <div className="flex flex-wrap items-center gap-2">
              {[['Script', 'Script'], ['Doc', 'Google Doc']].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={source === id} onClick={() => setSource(id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${source === id ? 'bg-purple-500' : 'bg-gray-800 text-gray-300'}`}>{label}</button>
              ))}
              {source === 'Script' && draft === null && (
                <button type="button" className={`${field} ml-auto`} onClick={() => setDraft({ text: task.script || '', base: version })}>Edit</button>
              )}
            </div>
            {source === 'Doc' ? <GoogleDoc link={task.driveLink} /> : draft === null ? (
              <>
                <div onMouseUp={pickQuote} onTouchEnd={pickQuote}>
                  {task.script ? <FormattedScript text={task.script} /> : <p className="text-gray-500">No script yet. Press Edit to write it.</p>}
                </div>
                {task.script && <p className="text-xs text-gray-500">Select any words to comment on them or suggest a change.</p>}
              </>
            ) : (
              <>
                <Editor value={draft.text} onChange={text => setDraft(current => ({ ...current, text }))} />
                {changedMeanwhile && (
                  <p role="alert" className="text-sm text-amber-300">
                    The script was changed while you were editing. Check History before saving over it.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={button} disabled={draft.text === (task.script || '')} onClick={() => save(version)}>
                    {changedMeanwhile ? 'Save mine anyway' : 'Save changes'}
                  </button>
                  <button type="button" className={field} onClick={() => setDraft(null)}>Cancel</button>
                </div>
              </>
            )}
          </section>

          <section className={panel}>
            <h3 className="font-bold">Your review</h3>
            <input aria-label="Review note" className={`${field} w-full`} placeholder="Note with your decision (optional)" value={note} onChange={e => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {[['Started', 'Start review'], ['Changes requested', 'Request changes'], ['Approved', 'Approve script']].map(([verdict, label]) => (
                <button key={verdict} type="button" className={button} disabled={!task.script?.trim() || draft !== null} onClick={() => review(verdict)}>{label}</button>
              ))}
            </div>
            {verdicts.length === 0 ? <p className="text-sm text-gray-500">No one has reviewed this version yet.</p> : (
              <ul className="space-y-1 text-sm">
                {verdicts.map(r => (
                  <li key={r.id}>
                    <span className="font-semibold">{r.by}</span> {VERDICT_TEXT[r.verdict]}
                    <span className="text-gray-400"> · {when(r.at)}</span>
                    {r.note && <span className="block text-gray-300">“{r.note}”</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className={`${panel} lg:col-span-2`}>
          <div className="flex flex-wrap gap-2">
            {[['Comments', `Comments (${open.length})`], ['History', 'History'], ['Activity', 'Who did what']].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${tab === id ? 'bg-purple-500' : 'bg-gray-800 text-gray-300'}`}>{label}</button>
            ))}
          </div>

          {tab === 'Comments' && (
            <>
              <form onSubmit={addComment} className="space-y-2">
                {quote && (
                  <p className="border-l-2 border-purple-400 pl-2 text-sm text-gray-300 break-words">
                    “{quote}” <button type="button" className="text-xs underline text-gray-400" onClick={() => setQuote('')}>remove</button>
                  </p>
                )}
                {quote && (
                  <textarea aria-label="Change the selected words to" rows={2} className={`${field} w-full`}
                    placeholder="Change it to… (optional)" value={suggestion} onChange={e => setSuggestion(e.target.value)} />
                )}
                <textarea aria-label="Comment" rows={3} className={`${field} w-full`} placeholder="Add a comment" value={comment} onChange={e => setComment(e.target.value)} />
                <button className={button}>Comment</button>
              </form>
              {open.length === 0 && <p className="text-sm text-gray-500">No open comments.</p>}
              <ul className="space-y-2">
                {(showResolved ? comments : open).slice().reverse().map(c => (
                  <Comment key={c.id} comment={c} version={version} send={send} path={path} />
                ))}
              </ul>
              {comments.length > open.length && (
                <button type="button" className="text-xs underline text-gray-400" onClick={() => setShowResolved(!showResolved)}>
                  {showResolved ? 'Hide reviewed' : `Show reviewed (${comments.length - open.length})`}
                </button>
              )}
            </>
          )}

          {tab === 'History' && <Versions task={task} onRestore={restore} />}

          {tab === 'Activity' && (
            <ul className="space-y-2 text-sm">
              {activity(task).length === 0 && <li className="text-gray-500">Nothing yet.</li>}
              {activity(task).map(item => (
                <li key={item.id}>
                  <span className="font-semibold">{item.by || 'Someone'}</span> {item.text}
                  <span className="text-gray-400"> · {when(item.at)}</span>
                  {item.note && <span className="block text-gray-300 break-words">“{item.note}”</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default ScriptReview;
