import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import CoursePipeline from './CoursePipeline';
import ScriptReview, { OverdueFlag, ReviewBadge, ReviewPriority, ReviewQueue } from './ScriptReview';
import { activeReviewers, HANDOFF, isOverdue, needsReview } from '../review';
import StatusBoard from '../tracker/StatusBoard';
import ProjectsView from '../tracker/ProjectsView';
import ProjectSelect, { ProjectChip } from '../tracker/ProjectSelect';
import { projectOf, withChildren } from '../tracker/projects';

const API = import.meta.env.PROD ? '/api/tracker' : 'http://localhost:3001/api/tracker';
// Large uploads and playback go straight to the function, past Hosting's time limit.
const FILE_API = import.meta.env.PROD ? 'https://api-vvuw6rft4q-uc.a.run.app/api/tracker' : API;
const PART_BYTES = 8 * 1024 * 1024;
const MAX_BYTES = 256 * PART_BYTES;
const PEOPLE = ['Shruti', 'Sim', 'Rashmi'];
const STATUSES = ['Not started', 'In progress', 'Review needed', 'Reviewed', 'Done'];
// Tasks saved before the statuses were renamed.
const OLD_STATUSES = { 'To do': 'Not started', Doing: 'In progress' };
const STUDIO_STAGES = [
  { id: 'Script', label: '1. Script', next: 'Record', action: 'Send to Sim' },
  { id: 'Record', label: '2. Sim records MP4', next: 'Video', action: 'Send to Shruti' },
  { id: 'Video', label: '3. Shruti makes video', next: 'Published', action: 'Mark published' },
  { id: 'Published', label: '4. Published' },
];
const FOOTAGE_STAGES = [
  { id: 'Raw', label: '1. Rashmi uploads footage', next: 'Editing', action: 'Send to Shruti' },
  { id: 'Editing', label: '2. Shruti edits', next: 'Review', action: 'Ask Rashmi to review' },
  { id: 'Review', label: '3. Rashmi reviews', next: 'Approved', action: 'Approve', back: 'Ask for changes' },
  { id: 'Approved', label: '4. Approved' },
];
const BOARDS = {
  'Soulful Mind Studio': STUDIO_STAGES,
  'Soulful Breath Studio': STUDIO_STAGES,
  'Wisdom Untethered Course': STUDIO_STAGES,
  "Rashmi's Work": FOOTAGE_STAGES,
};
// The course is tracked as a question-by-question pipeline, not as columns.
const COURSE = 'Wisdom Untethered Course';
const STATUS_STYLE = {
  'Not started': 'bg-gray-700 text-white',
  'In progress': 'bg-amber-400 text-gray-950',
  'Review needed': 'bg-rose-400 text-gray-950',
  Reviewed: 'bg-sky-300 text-gray-950',
  Done: 'bg-emerald-400 text-gray-950',
};

const PRIORITIES = ['High', 'Medium', 'Low'];
const PRIORITY_STYLE = {
  High: 'border-red-400 text-red-300',
  Medium: 'border-gray-700 text-gray-300',
  Low: 'border-gray-700 text-gray-400',
};
const COMMON_TAGS = ['#script', '#videorecord'];
// How far an idea has got, worked out from its sub-tasks.
const IDEA_STAGES = ['In the bucket', 'Planned', 'In progress', 'In review', 'Done'];
const ideaStage = ({ subtasks }) => {
  if (!subtasks.length) return 'In the bucket';
  if (subtasks.every(t => t.status === 'Done')) return 'Done';
  if (subtasks.some(t => t.status === 'Review needed' || t.status === 'Reviewed')) return 'In review';
  if (subtasks.some(t => t.status === 'In progress' || t.status === 'Done')) return 'In progress';
  return 'Planned';
};
const byPriority = (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);
// The most important unfinished sub-task; ties keep the order they were added.
const nextStep = ({ subtasks }) => subtasks.filter(t => t.status !== 'Done').sort(byPriority)[0];

const toDay = (d) => d.toLocaleDateString('en-CA');
const fileUrl = (file) => `${FILE_API}/files/${file.key}`;
const downloadUrl = (file) => `${fileUrl(file)}?download=${encodeURIComponent(file.name)}`;
const isFootage = (task) => FOOTAGE_STAGES.some(s => s.id === task.stage);
const field = 'rounded-lg bg-gray-950 border border-gray-700 px-2.5 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-400';
const button = 'inline-flex items-center gap-1 rounded-lg bg-purple-500 hover:bg-purple-600 px-3 py-1.5 text-sm font-semibold';
const toggle = 'text-xs font-semibold text-purple-300 hover:text-purple-200 text-left';

const check = async (res) => {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
};

// One retry loop per part, so a dropped connection does not restart a large upload.
const postPart = async (url, body, attempts = 3) => {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body }).catch(() => null);
    if (res && res.status < 500) return check(res);
    if (attempt === attempts) throw new Error('The upload was interrupted. Please try again.');
    await new Promise(resolve => setTimeout(resolve, attempt * 2000));
  }
};

function StatusSelect({ value, onChange }) {
  return (
    <select aria-label="Status" value={value} onChange={e => onChange(e.target.value)}
      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-400 ${STATUS_STYLE[value]}`}>
      {STATUSES.map(s => <option key={s} className="bg-gray-950 text-white">{s}</option>)}
    </select>
  );
}

function PrioritySelect({ value, onChange }) {
  return (
    <select aria-label="Priority" value={value} onChange={e => onChange(e.target.value)}
      className={`shrink-0 rounded-lg border bg-gray-950 px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-400 ${PRIORITY_STYLE[value]}`}>
      {PRIORITIES.map(p => <option key={p} value={p} className="bg-gray-950 text-white">{p} priority</option>)}
    </select>
  );
}

function Tags({ tags, onChange }) {
  const [draft, setDraft] = useState('');

  const add = (text) => {
    const added = text.split(/[\s,]+/).filter(Boolean).map(t => `#${t.replace(/^#+/, '').toLowerCase()}`);
    if (added.length) onChange([...new Set([...tags, ...added])]);
    setDraft('');
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map(tag => (
        <button key={tag} type="button" aria-label={`Remove tag ${tag}`} onClick={() => onChange(tags.filter(t => t !== tag))}
          className="rounded-full bg-purple-500/20 px-2 py-0.5 text-xs text-purple-200 hover:bg-red-500/30">
          {tag} ×
        </button>
      ))}
      {COMMON_TAGS.filter(t => !tags.includes(t)).map(tag => (
        <button key={tag} type="button" onClick={() => add(tag)}
          className="rounded-full border border-dashed border-gray-700 px-2 py-0.5 text-xs text-gray-500 hover:text-white">
          + {tag}
        </button>
      ))}
      {/* Not a <form>, so it can sit inside one. */}
      <input aria-label="Add a tag" placeholder="other tag" value={draft} onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(draft); } }} onBlur={() => add(draft)}
        className="w-20 border-b border-gray-800 bg-transparent text-xs text-white placeholder-gray-600 focus:outline-none focus:border-purple-400" />
    </div>
  );
}

function IdeaProgress({ idea }) {
  const stage = ideaStage(idea);
  const reached = IDEA_STAGES.indexOf(stage);
  const next = nextStep(idea);
  const done = idea.subtasks.filter(t => t.status === 'Done').length;

  return (
    <div className="space-y-2">
      <div role="progressbar" aria-label="Idea progress" aria-valuemin={0} aria-valuemax={IDEA_STAGES.length - 1}
        aria-valuenow={reached} aria-valuetext={stage} className="grid grid-cols-5 gap-1">
        {IDEA_STAGES.map((name, i) => (
          <div key={name} className="space-y-1">
            <div className={`h-1.5 rounded-full ${i > reached ? 'bg-gray-800' : stage === 'Done' ? 'bg-emerald-400' : 'bg-purple-400'}`} />
            <p className={`text-[10px] leading-tight ${i === reached ? 'font-bold text-white' : 'text-gray-500'}`}>{name}</p>
          </div>
        ))}
      </div>
      <p className="text-sm break-words">
        <span className="font-semibold text-amber-300">Next step: </span>
        {next ? `${next.title} · ${next.assignee || 'nobody assigned yet'}${next.priority === 'High' ? ' · High priority' : ''}`
          : idea.subtasks.length ? 'Nothing left, this idea is done.' : 'Add the first sub-task below.'}
        {idea.subtasks.length > 0 && <span className="text-gray-400"> ({done}/{idea.subtasks.length} done)</span>}
      </p>
    </div>
  );
}

function AssigneeSelect({ value, onChange }) {
  return (
    <select aria-label="Assigned to" className={field} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Unassigned</option>
      {PEOPLE.map(p => <option key={p}>{p}</option>)}
    </select>
  );
}

function SavedText({ label, value, placeholder, rows, onSave }) {
  // null means "show what is saved", so background refreshes never overwrite typing.
  const [draft, setDraft] = useState(null);
  const save = async () => { if (await onSave(draft)) setDraft(null); };

  return (
    <div className="space-y-2">
      <textarea aria-label={label} rows={rows} className={`${field} w-full`} placeholder={placeholder}
        value={draft ?? value} onChange={e => setDraft(e.target.value)} />
      {draft !== null && draft !== value && <button type="button" className={button} onClick={save}>Save {label.toLowerCase()}</button>}
    </div>
  );
}

function VideoPlayer({ video }) {
  return (
    <>
      <video key={video.key} controls preload="metadata" className="w-full max-h-72 rounded-lg bg-black" src={fileUrl(video)} />
      <p className="text-xs text-gray-400 break-words">
        <a className="underline" href={downloadUrl(video)}>Download {video.name}</a>
        {video.uploadedBy && ` · uploaded by ${video.uploadedBy}`} on {toDay(new Date(video.uploadedAt))}
      </p>
    </>
  );
}

function VideoUpload({ label, video, onUpload }) {
  const [progress, setProgress] = useState(null);

  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setProgress(0);
    await onUpload(file, setProgress);
    setProgress(null);
  };

  return (
    <div className="space-y-1">
      {video && <VideoPlayer video={video} />}
      <label className="block text-xs text-gray-300 space-y-1">
        <span>{progress !== null ? `Uploading ${label}… ${progress}% (keep this page open)` : `${video ? 'Replace' : 'Upload'} ${label} (MP4, up to 2 GB)`}</span>
        <input type="file" accept=".mp4,video/mp4,audio/mp4" disabled={progress !== null} onChange={upload} className="block w-full text-sm" />
      </label>
    </div>
  );
}

function Recording({ task, actions, expanded }) {
  const [open, setOpen] = useState(Boolean(expanded));

  return (
    <div className="w-full space-y-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={toggle}>
        {open ? 'Hide' : task.script ? 'Open' : 'Add'} script & recording
        {task.recording && <span className="text-emerald-300"> · MP4 uploaded</span>}
        {!task.recording && task.script && (!task.stage || task.stage === 'Record') && <span className="text-amber-300"> · awaiting MP4</span>}
      </button>
      {open && (
        <div className="space-y-2">
          <SavedText label="Script" rows={expanded ? 16 : 6} placeholder="Type or paste the script to record"
            value={task.script || ''} onSave={script => actions.update({ script })} />
          <VideoUpload label="the recording" video={task.recording} onUpload={(file, onProgress) => actions.upload(file, onProgress)} />
        </div>
      )}
    </div>
  );
}

function PublishedLink({ value, onSave }) {
  const [draft, setDraft] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (await onSave(draft.trim())) setDraft(null);
  };

  return (
    <form onSubmit={submit} className="space-y-1">
      <div className="flex gap-2">
        <input aria-label="Video link" type="url" className={`${field} flex-1 min-w-0`} placeholder="Video link"
          value={draft ?? value} onChange={e => setDraft(e.target.value)} />
        {draft !== null && draft !== value && <button className={button}>Save</button>}
      </div>
      {value && <a className="block text-xs underline text-purple-300" href={value} target="_blank" rel="noreferrer">Watch video</a>}
    </form>
  );
}

function ReviewLink({ task, onOpen, onPriority }) {
  const reviewers = activeReviewers(task);
  const open = (task.comments || []).filter(c => !c.resolved).length;
  // Once a script is recorded there is nothing left to chase.
  const pending = task.stage === 'Script' || task.stage === 'Record';

  return (
    <div className="w-full space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <OverdueFlag task={task} />
        {(pending || task.reviews?.length > 0) && <ReviewBadge task={task} />}
        {pending && <ReviewPriority task={task} onChange={onPriority} />}
        <button type="button" className={toggle} onClick={onOpen}>
          Review script{open > 0 && ` · ${open} open comment${open > 1 ? 's' : ''}`}
        </button>
      </div>
      {HANDOFF[task.stage] && (
        <p className="text-xs text-gray-300">
          With {task.assignee || 'nobody'} to {HANDOFF[task.stage].does}
          {HANDOFF[task.stage].person && ` · next: ${HANDOFF[task.stage].person}`}
        </p>
      )}
      {task.claudeLink || task.driveLink ? (
        <p className="flex flex-wrap gap-3 text-xs">
          {task.claudeLink && <a className="underline text-purple-300" href={task.claudeLink} target="_blank" rel="noreferrer">Claude project ↗</a>}
          {task.driveLink && <a className="underline text-purple-300" href={task.driveLink} target="_blank" rel="noreferrer">Google Drive ↗</a>}
        </p>
      ) : null}
      {(!task.claudeLink || !task.driveLink) && (
        <button type="button" className="text-xs font-semibold text-amber-300" onClick={onOpen}>
          Add {[!task.claudeLink && 'Claude project', !task.driveLink && 'Drive'].filter(Boolean).join(' and ')} link
        </button>
      )}
      {reviewers.length > 0 && <p className="text-xs text-amber-300">● {reviewers.join(' and ')} reviewing now</p>}
    </div>
  );
}

const URL_PATTERN = /https?:\/\/\S+/g;

// A short, readable name for a web address: the file name if it has one, else the site.
const linkName = (link) => {
  try {
    const url = new URL(link);
    const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
    return /\.[a-z0-9]{2,4}$/i.test(last) ? last : url.hostname.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
};

// Web addresses in a title become short links, so the words stay readable. A title
// that is only an address takes the name of what it belongs to.
function TaskTitle({ title, fallback, done }) {
  const links = title.match(URL_PATTERN) || [];
  const words = title.replace(URL_PATTERN, '').trim() || fallback || (links[0] ? linkName(links[0]) : title);
  return (
    <div className="min-w-0 space-y-0.5">
      <p className={`text-sm font-semibold break-words ${done ? 'line-through text-gray-500' : ''}`}>{words}</p>
      {links.map(link => (
        <a key={link} href={link} title={link} target="_blank" rel="noreferrer" className="block truncate text-xs text-purple-300 underline">
          {linkName(link)} ↗
        </a>
      ))}
    </div>
  );
}

function QuickAdd({ person, onAdd }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    if (await onAdd(title)) setTitle('');
    setBusy(false);
  };

  return (
    <form onSubmit={submit}>
      <input aria-label={`New task for ${person}`} className="w-full bg-transparent border-b border-gray-800 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-400"
        placeholder="+ Add a task, then press Enter" value={title} readOnly={busy} onChange={e => setTitle(e.target.value)} />
    </form>
  );
}

// The words of a task, or the name of what it belongs to when it is only a web address.
const taskName = (task) => {
  const links = task.title.match(URL_PATTERN) || [];
  return task.title.replace(URL_PATTERN, '').trim() || task.ideaTitle || (links[0] ? linkName(links[0]) : task.title);
};

// One line per task: tick it off, or click it for everything else.
function TaskRow({ task, onToggle, onOpen }) {
  const done = task.status === 'Done';

  return (
    <li className="flex items-start gap-3 py-2.5">
      <input type="checkbox" aria-label={`Done: ${taskName(task)}`} checked={done} onChange={e => onToggle(e.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 accent-emerald-400" />
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left hover:text-purple-200">
        <span className={`block text-sm break-words ${done ? 'line-through text-gray-500' : ''}`}>{taskName(task)}</span>
        {!done && (
          <span className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
            <ProjectChip project={task.project} />
            {task.priority === 'High' && <span className="rounded-full bg-red-500/20 px-2 text-xs text-red-300">High</span>}
            {task.status !== 'Not started' && <span className={`rounded-full px-2 text-xs ${STATUS_STYLE[task.status]}`}>{task.status}</span>}
            {isOverdue(task) && <span className="rounded-full bg-red-600 px-2 text-xs font-semibold text-white">Review overdue</span>}
          </span>
        )}
      </button>
    </li>
  );
}

// Closes only with the button, so a stray click cannot throw away a half-typed script.
function TaskPanel({ task, projects, onProject, onChange, onDelete, onClose, children }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={taskName(task)} className="fixed inset-0 z-[60] flex justify-end bg-black/60">
      <div className="h-full w-full max-w-xl overflow-y-auto border-l border-gray-800 bg-gray-900 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <TaskTitle title={task.title} fallback={task.ideaTitle} />
          <button type="button" className={field} onClick={onClose}>Close</button>
        </div>
        {task.ideaTitle && <p className="text-xs text-gray-400">{task.ideaTitle}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <StatusSelect value={task.status} onChange={status => onChange({ status })} />
          <PrioritySelect value={task.priority} onChange={priority => onChange({ priority })} />
          <AssigneeSelect value={task.assignee} onChange={assignee => onChange({ assignee })} />
          <input aria-label="Day" type="date" className={field} value={task.date} onChange={e => onChange({ date: e.target.value })} />
        </div>
        {onProject && (
          <label className="flex flex-wrap items-center gap-2 text-sm text-gray-300">
            Project
            <ProjectSelect projects={projects} value={task.project?.id || ''} onChange={onProject} />
            {task.siblings > 1 && <span className="text-xs text-gray-500">Moves all {task.siblings} tasks of this idea</span>}
          </label>
        )}
        <Tags tags={task.tags} onChange={tags => onChange({ tags })} />
        {children}
        {onDelete && <button type="button" className="text-xs text-gray-500 hover:text-red-400" onClick={onDelete}>Delete task</button>}
      </div>
    </div>
  );
}

function Footage({ task, actions, expanded }) {
  const [open, setOpen] = useState(expanded || task.stage === 'Raw' || task.stage === 'Review');
  const [sending, setSending] = useState(false);
  const images = task.images || [];

  const addImages = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    setSending(true);
    await actions.addImages(files);
    setSending(false);
  };

  return (
    <div className="w-full space-y-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={toggle}>
        {open ? 'Hide' : 'Open'} footage, B-roll & notes
        <span className={task.recording ? 'text-emerald-300' : 'text-amber-300'}> · {task.recording ? 'raw MP4 uploaded' : 'awaiting raw MP4'}</span>
        {images.length > 0 && <span className="text-gray-400"> · {images.length} image{images.length > 1 ? 's' : ''}</span>}
      </button>
      {open && (
        <div className="flex flex-col gap-4">
          <section className="space-y-1">
            <h3 className="text-xs font-bold text-white">Raw footage</h3>
            <VideoUpload label="raw footage" video={task.recording} onUpload={(file, onProgress) => actions.upload(file, onProgress)} />
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-bold text-white">B-roll images</h3>
            {images.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {images.map(image => (
                  <div key={image.key} className="relative">
                    <a href={downloadUrl(image)} title={`Download ${image.name}`}>
                      <img src={fileUrl(image)} alt={image.name} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                    </a>
                    <button type="button" aria-label={`Remove ${image.name}`} className="absolute top-1 right-1 rounded bg-black/70 p-1 hover:text-red-400"
                      onClick={() => window.confirm(`Remove "${image.name}"?`) && actions.removeImage(image.key)}>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <label className="block text-xs text-gray-300 space-y-1">
              <span>{sending ? 'Uploading images…' : 'Add images (JPG, PNG or WebP, under 8 MB each)'}</span>
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={sending} onChange={addImages} className="block w-full text-sm" />
            </label>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs font-bold text-white">Notes and review comments</h3>
            <SavedText label="Notes" rows={4} placeholder="Instructions, ideas, or changes needed after review"
              value={task.notes || ''} onSave={notes => actions.update({ notes })} />
          </section>

          {task.stage !== 'Raw' && (
            /* At review time the edited video is what matters, so it moves to the top. */
            <section className={`space-y-2 ${task.stage === 'Editing' ? '' : 'order-first'}`}>
              <h3 className="text-xs font-bold text-white">Edited video for review</h3>
              <VideoUpload label="edited video" video={task.finalVideo} onUpload={(file, onProgress) => actions.upload(file, onProgress, 'final')} />
              <PublishedLink value={task.link || ''} onSave={link => actions.update({ link })} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Board({ name, stages, videos, today, onCreate, onUpdate, onDelete, details }) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const footage = stages === FOOTAGE_STAGES;

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (await onCreate({ title, [footage ? 'notes' : 'script']: text, studio: name, date: today })) {
      setTitle('');
      setText('');
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-2 rounded-2xl border border-gray-800 bg-gray-950/60 p-4">
        <div className="flex flex-wrap gap-2">
          <input aria-label="Topic" className={`${field} flex-1 min-w-48`} placeholder={footage ? 'Topic of the video' : `New video for ${name}`}
            value={title} onChange={e => setTitle(e.target.value)} />
          <button className={button}><Plus className="w-4 h-4" />Add video</button>
        </div>
        <textarea aria-label={footage ? 'Notes' : 'Script'} rows={3} className={`${field} w-full`}
          placeholder={footage ? 'What is it about? Any instructions for editing (optional)' : 'Script (you can add it later)'}
          value={text} onChange={e => setText(e.target.value)} />
        {footage && <p className="text-xs text-gray-400">After adding the topic, upload the raw MP4 and B-roll images on its card below.</p>}
      </form>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 items-start">
        {stages.map((stage, index) => {
          const items = videos.filter(v => v.task.stage === stage.id);
          return (
            <section key={stage.id} className="rounded-2xl border border-gray-800 bg-gray-950/60 p-3 space-y-3">
              <h2 className="flex justify-between gap-2 text-sm font-bold">
                <span>{stage.label}</span><span className="text-gray-400">{items.length}</span>
              </h2>
              {items.length === 0 && <p className="text-sm text-gray-500">Nothing here.</p>}
              {items.map(({ ideaId, task }) => (
                <div key={task.id} className="rounded-xl bg-gray-900 border border-gray-800 p-3 space-y-2">
                  <div className="flex justify-between gap-2">
                    <p className="text-sm font-semibold break-words min-w-0">{task.title}</p>
                    <button aria-label="Delete video" className="text-gray-500 hover:text-red-400 shrink-0" onClick={() => onDelete(ideaId, task.title)}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {stage.next && (
                    <>
                      <p className="text-xs text-gray-400">{task.assignee || 'Unassigned'}{task.date && ` · ${task.date}`}</p>
                      <div className="flex flex-wrap gap-2">
                        <StatusSelect value={task.status} onChange={status => onUpdate(ideaId, task.id, { status })} />
                        <PrioritySelect value={task.priority} onChange={priority => onUpdate(ideaId, task.id, { priority })} />
                      </div>
                    </>
                  )}
                  <Tags tags={task.tags} onChange={tags => onUpdate(ideaId, task.id, { tags })} />
                  {details(ideaId, task)}
                  {!footage && (stage.id === 'Video' || stage.id === 'Published') && (
                    <PublishedLink value={task.link || ''} onSave={link => onUpdate(ideaId, task.id, { link })} />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {index > 0 && (
                      <button className={field} onClick={() => onUpdate(ideaId, task.id, { stage: stages[index - 1].id, date: today })}>
                        {stage.back || 'Back'}
                      </button>
                    )}
                    {stage.next && (
                      <button className={button} onClick={() => onUpdate(ideaId, task.id, { stage: stage.next, date: today })}>{stage.action}</button>
                    )}
                  </div>
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function AddSubtask({ me, today, onAdd }) {
  const [script, setScript] = useState(null);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState(me);
  const [date, setDate] = useState(today);
  const [priority, setPriority] = useState('Medium');

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (await onAdd({ title, assignee, date, priority, script: script ?? '' })) {
      setTitle('');
      setScript(null);
      setPriority('Medium');
    }
  };

  const toggleScript = () => {
    if (script === null) { setScript(''); setAssignee('Sim'); } else { setScript(null); setAssignee(me); }
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2 pt-3 border-t border-gray-800">
      <input className={`${field} flex-1 min-w-48`} placeholder="Add a sub-task (you can type #tags)" value={title} onChange={e => setTitle(e.target.value)} />
      <AssigneeSelect value={assignee} onChange={setAssignee} />
      <input aria-label="Day" type="date" className={field} value={date} onChange={e => setDate(e.target.value)} />
      <PrioritySelect value={priority} onChange={setPriority} />
      <button type="button" className={field} onClick={toggleScript}>{script === null ? 'Add script' : 'Remove script'}</button>
      <button className={button}><Plus className="w-4 h-4" />Add</button>
      {script !== null && (
        <textarea aria-label="Script" rows={6} className={`${field} w-full`} placeholder="Script for Sim to record"
          value={script} onChange={e => setScript(e.target.value)} />
      )}
    </form>
  );
}

// `me` is the signed-in person; the sign-in is added to requests in auth.js.
function Tracker({ me }) {
  const api = API;
  const fileApi = FILE_API;
  const [ideas, setIdeas] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectFilter, setProjectFilter] = useState('');
  const [settingUp, setSettingUp] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState('daily');
  const [tag, setTag] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [reviewing, setReviewing] = useState(null);
  const [openTask, setOpenTask] = useState(null);
  const [showReviews, setShowReviews] = useState(false);
  const [doneShown, setDoneShown] = useState(() => { try { return localStorage.getItem('tracker-done') || 'day'; } catch { return 'day'; } });
  useEffect(() => { try { localStorage.setItem('tracker-done', doneShown); } catch { /* storage blocked */ } }, [doneShown]);
  const today = toDay(new Date());
  const [day, setDay] = useState(today);
  const [newIdea, setNewIdea] = useState('');
  const autoSetup = useRef(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch(`${api}/ideas`);
      if (!res.ok) throw new Error();
      setIdeas((await res.json()).map(idea => ({
        ...idea,
        subtasks: idea.subtasks.map(t => ({ ...t, createdAt: idea.createdAt, status: OLD_STATUSES[t.status] || t.status, priority: t.priority || 'Medium', tags: t.tags || [] })),
      })));
      setError('');
      // Projects are optional: the tracker still works if they fail to load.
      let pres = await fetch(`${api}/projects`).catch(() => null);
      // The studios and the course live under Projects. If one has no project yet (first run, or
      // projects made before boards were linked), set them up once: it only adds, never removes.
      if (pres?.ok) {
        let list = await pres.json();
        if (!autoSetup.current && Object.keys(BOARDS).some(name => !list.some(p => p.board === name))) {
          autoSetup.current = true;
          pres = await fetch(`${api}/projects/seed`, { method: 'POST' }).catch(() => null);
          if (pres?.ok) list = (await pres.json()).projects || list;
        }
        setProjects(list);
      }
    } catch {
      setError('Could not load the tracker. Is the backend running?');
    } finally {
      setLoading(false);
    }
  }, [api]);

  // Refresh periodically so each person sees the others' updates.
  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    window.addEventListener('focus', load);
    return () => { clearInterval(timer); window.removeEventListener('focus', load); };
  }, [load]);

  const send = async (method, path, body) => {
    try {
      const res = await fetch(`${api}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      await check(res);
      await load();
      return true;
    } catch (e) {
      // Refresh first (it clears the error), so a refused change shows the latest text.
      await load();
      setError(e.message || 'That change was not saved. Please try again.');
      return false;
    }
  };

  const updateTask = (ideaId, taskId, patch) => send('PUT', `/ideas/${ideaId}/subtasks/${taskId}`, patch);

  // load() clears the error, so a failure message is set after refreshing.
  const runUpload = async (work) => {
    try {
      await work();
      await load();
    } catch (e) {
      await load();
      setError(e.message || 'The file was not uploaded. Please try again.');
    }
  };

  const taskActions = (ideaId, taskId) => {
    const path = `/ideas/${ideaId}/subtasks/${taskId}`;
    return {
      update: patch => updateTask(ideaId, taskId, patch),
      upload: (file, onProgress, kind = 'recording') => runUpload(async () => {
        if (file.size > MAX_BYTES) throw new Error('The file is larger than 2 GB.');
        const uploadId = crypto.randomUUID();
        const total = Math.max(1, Math.ceil(file.size / PART_BYTES));
        for (let part = 0; part < total; part++) {
          const query = new URLSearchParams({ uploadId, part, total, kind, name: file.name, by: me, date: today });
          await postPart(`${fileApi}${path}/recording?${query}`, file.slice(part * PART_BYTES, (part + 1) * PART_BYTES));
          onProgress(Math.round(((part + 1) / total) * 100));
        }
      }),
      addImages: files => runUpload(async () => {
        for (const file of files) {
          if (file.size > PART_BYTES) throw new Error(`${file.name} is larger than 8 MB.`);
          const query = new URLSearchParams({ uploadId: crypto.randomUUID(), name: file.name, by: me });
          await postPart(`${fileApi}${path}/images?${query}`, file, 1);
        }
      }),
      removeImage: key => send('DELETE', `${path}/images/${key}`),
    };
  };

  // A course question is only saved once there is something to record about it.
  const saveLesson = async (lesson, patch) => {
    if (lesson.task) return updateTask(lesson.ideaId, lesson.task.id, patch);
    try {
      const res = await fetch(`${api}/ideas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: lesson.title, studio: COURSE, createdBy: me, date: '', script: patch.script }),
      });
      await check(res);
      const idea = await res.json();
      return updateTask(idea.id, idea.subtasks[0].id, patch);
    } catch (e) {
      setError(e.message || 'That change was not saved. Please try again.');
      return false;
    }
  };

  const openReview = (ideaId, taskId) => setReviewing({ ideaId, taskId });

  const details = (ideaId, t, expanded) => (isFootage(t)
    ? <Footage task={t} actions={taskActions(ideaId, t.id)} expanded={expanded} />
    : (
      <>
        {/* Only studio videos have stages, and only they have a script review. */}
        {t.stage && <ReviewLink task={t} onOpen={() => openReview(ideaId, t.id)}
          onPriority={reviewPriority => updateTask(ideaId, t.id, { reviewPriority })} />}
        <Recording task={t} actions={taskActions(ideaId, t.id)} expanded={expanded} />
      </>
    ));

  const addIdea = async (e) => {
    e.preventDefault();
    if (!newIdea.trim()) return;
    if (await send('POST', '/ideas', { title: newIdea, createdBy: me })) setNewIdea('');
  };

  const setupProjects = async () => {
    setSettingUp(true);
    await send('POST', '/projects/seed');
    setSettingUp(false);
  };
  const tasks = ideas.flatMap(i => i.subtasks.map(t => ({
    ...t, ideaId: i.id, daily: Boolean(i.daily), project: projectOf(i, projects), siblings: i.subtasks.length, scriptId: i.scriptId || '',
    ideaTitle: i.studio ? `${i.studio} · ${BOARDS[i.studio]?.find(s => s.id === t.stage)?.label}` : i.daily ? '' : i.title,
  })));
  const general = ideas.filter(i => !i.studio && !i.daily);
  // Unfinished work from earlier days carries over into today's list.
  const allTags = [...new Set(tasks.flatMap(t => t.tags))].sort();
  // A tag that has since been removed everywhere stops filtering.
  const activeTag = allTags.includes(tag) ? tag : '';
  const projectIds = projectFilter && projects.some(p => p.id === projectFilter) ? withChildren(projects, projectFilter) : null;
  const tagged = t => (!activeTag || t.tags.includes(activeTag)) && (!projectIds || (t.project && projectIds.has(t.project.id)));
  const dayTasks = tasks
    .filter(t => t.date === day || (day === today && t.date && t.date < today && t.status !== 'Done')
      || (doneShown === 'all' && t.status === 'Done'))
    .filter(t => doneShown !== 'hide' || t.status !== 'Done')
    .filter(tagged)
    .sort((a, b) => (a.status === 'Done') - (b.status === 'Done')
      || (a.status === 'Done' ? String(b.date).localeCompare(String(a.date)) : byPriority(a, b)));
  const shownIdeas = general
    .filter(i => !activeTag || i.subtasks.some(tagged))
    .filter(i => !stageFilter || ideaStage(i) === stageFilter)
    .sort((a, b) => IDEA_STAGES.indexOf(ideaStage(a)) - IDEA_STAGES.indexOf(ideaStage(b)));
  // Your own list comes first.
  const columns = [me, ...PEOPLE.filter(p => p !== me), ''].filter(p => p || dayTasks.some(t => !t.assignee));
  const panelTask = openTask && tasks.find(t => t.ideaId === openTask.ideaId && t.id === openTask.id);
  const waiting = tasks.filter(t => needsReview(t));
  const overdue = waiting.filter(isOverdue).length;

  const reviewIdea = reviewing && ideas.find(i => i.id === reviewing.ideaId);
  const reviewTask = reviewIdea?.subtasks.find(t => t.id === reviewing.taskId);

  const reviewQueue = studio => (
    <ReviewQueue
      items={ideas.filter(i => i.studio && (!studio || i.studio === studio))
        .flatMap(i => i.subtasks.filter(tagged).map(task => ({ ideaId: i.id, task, studio: i.studio })))}
      onOpen={openReview}
      onPriority={(ideaId, taskId, reviewPriority) => updateTask(ideaId, taskId, { reviewPriority })}
    />
  );

  // A studio's stage board, or the course's lesson pipeline, shown inside its project.
  const boardContent = (board) => (board === COURSE ? (
    // The list is newest first, so reversed lets the oldest duplicate win.
    <CoursePipeline
      videos={ideas.filter(i => i.studio === COURSE && i.subtasks[0]).map(i => ({ ideaId: i.id, task: i.subtasks[0] })).reverse()}
      onSave={saveLesson}
      onReview={openReview}
    />
  ) : (
    <div className="space-y-4">
      {BOARDS[board] === STUDIO_STAGES && reviewQueue(board)}
      <Board
        key={board}
        name={board}
        stages={BOARDS[board]}
        videos={ideas.filter(i => i.studio === board && i.subtasks[0] && tagged(i.subtasks[0])).map(i => ({ ideaId: i.id, task: i.subtasks[0] }))}
        today={today}
        onCreate={body => send('POST', '/ideas', { ...body, createdBy: me })}
        onUpdate={updateTask}
        onDelete={(id, title) => window.confirm(`Delete "${title}" and its files?`) && send('DELETE', `/ideas/${id}`)}
        details={details}
      />
    </div>
  ));

  const shiftDay = (n) => {
    const d = new Date(`${day}T12:00:00`);
    d.setDate(d.getDate() + n);
    setDay(toDay(d));
  };

  if (reviewTask) {
    return (
      <div className="max-w-7xl mx-auto space-y-4">
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <ScriptReview key={reviewTask.id} task={reviewTask} title={reviewTask.title} studio={reviewIdea.studio} me={me} people={PEOPLE} today={today}
          api={api} path={`/ideas/${reviewing.ideaId}/subtasks/${reviewing.taskId}`} send={send} reload={load}
          onClose={() => setReviewing(null)} />
      </div>
    );
  }

  return (
    <div className={`${view === 'ideas' ? 'max-w-5xl' : 'max-w-7xl'} mx-auto space-y-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Work Tracker</h1>
        <p className="text-sm text-gray-400">Signed in as {me}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[['daily', 'Daily'], ['status', 'Status board'], ['projects', 'Projects'], ['ideas', `Ideas bucket (${general.length})`], ].map(([id, label]) => (
          <button key={id} onClick={() => setView(id)}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${view === id ? 'bg-purple-500' : 'bg-gray-800 text-gray-300'}`}>
            {label}
          </button>
        ))}
        {projects.length > 0 && (
          <ProjectSelect projects={projects} value={projectFilter} onChange={setProjectFilter} emptyLabel="All projects" label="Filter by project" />
        )}
        {!loading && projects.length === 0 && (
          <button type="button" className={button} disabled={settingUp} onClick={setupProjects}
            title="Creates a project for each board, plus Relationship, Meditation and Breathwork inside Soulful Mind Studio. Existing tasks are kept.">
            {settingUp ? 'Setting up…' : 'Set up projects'}
          </button>
        )}
        {allTags.length > 0 && (
          <select aria-label="Filter by tag" className={field} value={activeTag} onChange={e => setTag(e.target.value)}>
            <option value="">All tags</option>
            {allTags.map(t => <option key={t}>{t}</option>)}
          </select>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {loading && <p className="text-sm text-gray-400">Loading…</p>}

      {view === 'daily' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button aria-label="Previous day" className={field} onClick={() => shiftDay(-1)}>‹</button>
            <input aria-label="Day" type="date" className={field} value={day} onChange={e => e.target.value && setDay(e.target.value)} />
            <button aria-label="Next day" className={field} onClick={() => shiftDay(1)}>›</button>
            {day !== today && <button className={field} onClick={() => setDay(today)}>Today</button>}
            <select aria-label="Done tasks" className={field} value={doneShown} onChange={e => setDoneShown(e.target.value)}>
              <option value="day">Done: this day</option>
              <option value="all">Done: all days</option>
              <option value="hide">Done: hidden</option>
            </select>
            {waiting.length > 0 && (
              <button type="button" aria-expanded={showReviews} onClick={() => setShowReviews(!showReviews)}
                className={`ml-auto rounded-lg px-3 py-1.5 text-sm font-semibold ${overdue ? 'bg-red-600 text-white' : 'bg-gray-800 text-gray-300'}`}>
                {overdue ? `⚠ ${overdue} script${overdue > 1 ? 's' : ''} overdue for review` : `${waiting.length} script${waiting.length > 1 ? 's' : ''} to review`}
              </button>
            )}
          </div>
          {showReviews && reviewQueue()}

          <div className="grid gap-4 md:grid-cols-3 items-start">
            {columns.map(person => {
              const mine = dayTasks.filter(t => t.assignee === person);
              const left = mine.filter(t => t.status !== 'Done').length;
              return (
                <section key={person || 'none'} className="rounded-2xl bg-gray-950/60 p-4">
                  <h2 className="flex items-baseline justify-between font-bold">
                    <span>{person || 'Unassigned'}</span>
                    <span className="text-xs font-normal text-gray-500">{left ? `${left} to do` : mine.length ? 'All done' : ''}</span>
                  </h2>
                  {person && (
                    <QuickAdd person={person} onAdd={title => send('POST', '/ideas', { daily: true, title, assignee: person, date: day, createdBy: me, projectId: projectFilter })} />
                  )}
                  <ul className="divide-y divide-gray-800">
                    {mine.map(t => (
                      <TaskRow key={t.id} task={t}
                        // Finishing a carried-over task records it on the day it was done.
                        onToggle={done => updateTask(t.ideaId, t.id, done
                          ? (t.date < day ? { status: 'Done', date: day } : { status: 'Done' })
                          : { status: 'Not started' })}
                        onOpen={() => setOpenTask({ ideaId: t.ideaId, id: t.id })} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>

        </>
      )}

      {view === 'projects' && (
        <ProjectsView projects={projects} tasks={tasks.map(t => ({ ...t, name: taskName(t) }))} api={api} people={PEOPLE} me={me} today={today}
          send={send} statusStyle={STATUS_STYLE} onSetup={setupProjects} settingUp={settingUp}
          boards={BOARDS} renderBoard={boardContent}
          onOpenTask={t => setOpenTask({ ideaId: t.ideaId, id: t.id })} />
      )}

      {view === 'status' && (
        <StatusBoard
          tasks={tasks.filter(tagged).map(t => ({ ...t, name: taskName(t) }))}
          people={PEOPLE} me={me} today={today} statusStyle={STATUS_STYLE}
          projectFor={t => t.project}
          onStatus={(t, patch) => updateTask(t.ideaId, t.id, patch)}
          onOpen={t => setOpenTask({ ideaId: t.ideaId, id: t.id })} />
      )}

      {panelTask && (
        <TaskPanel key={panelTask.id} task={panelTask} projects={projects}
          onProject={projects.length ? projectId => send('PUT', `/ideas/${panelTask.ideaId}/project`, { projectId }) : undefined}
          onChange={patch => updateTask(panelTask.ideaId, panelTask.id, patch)}
          onDelete={panelTask.daily ? async () => {
            if (window.confirm(`Delete "${panelTask.title}"?`) && await send('DELETE', `/ideas/${panelTask.ideaId}`)) setOpenTask(null);
          } : undefined}
          onClose={() => setOpenTask(null)}>
          {details(panelTask.ideaId, panelTask, true)}
        </TaskPanel>
      )}

      {view === 'ideas' && (
        <>
          <form onSubmit={addIdea} className="flex gap-2">
            <input className={`${field} flex-1`} placeholder="Drop a new idea into the bucket" value={newIdea} onChange={e => setNewIdea(e.target.value)} />
            <button className={button}><Plus className="w-4 h-4" />Add idea</button>
          </form>

          {!loading && general.length === 0 && <p className="text-sm text-gray-500">No ideas yet. Add the first one above.</p>}

          <div className="flex flex-wrap gap-2">
            {['', ...IDEA_STAGES].map(s => (
              <button key={s || 'all'} aria-pressed={stageFilter === s} onClick={() => setStageFilter(s)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${stageFilter === s ? 'bg-purple-500' : 'bg-gray-800 text-gray-300'}`}>
                {s || 'All'} ({s ? general.filter(i => ideaStage(i) === s).length : general.length})
              </button>
            ))}
          </div>
          {general.length > 0 && shownIdeas.length === 0 && <p className="text-sm text-gray-500">No ideas match this filter.</p>}

          {shownIdeas.map(idea => (
            <section key={idea.id} className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold">{idea.title}</h2>
                  {idea.createdBy && <p className="text-xs text-gray-400">Added by {idea.createdBy}</p>}
                </div>
                <button aria-label="Delete idea" className="text-gray-500 hover:text-red-400"
                  onClick={() => window.confirm(`Delete "${idea.title}" and its sub-tasks?`) && send('DELETE', `/ideas/${idea.id}`)}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <IdeaProgress idea={idea} />

              {idea.subtasks.map(t => (
                <div key={t.id} className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-48"><TaskTitle title={t.title} done={t.status === 'Done'} /></div>
                  <AssigneeSelect value={t.assignee} onChange={assignee => updateTask(idea.id, t.id, { assignee })} />
                  <input aria-label="Day" type="date" className={field} value={t.date} onChange={e => updateTask(idea.id, t.id, { date: e.target.value })} />
                  <StatusSelect value={t.status} onChange={status => updateTask(idea.id, t.id, { status })} />
                  <PrioritySelect value={t.priority} onChange={priority => updateTask(idea.id, t.id, { priority })} />
                  <button aria-label="Delete sub-task" className="text-gray-500 hover:text-red-400"
                    onClick={() => window.confirm(`Delete "${t.title}"?`) && send('DELETE', `/ideas/${idea.id}/subtasks/${t.id}`)}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <div className="w-full"><Tags tags={t.tags} onChange={tags => updateTask(idea.id, t.id, { tags })} /></div>
                  {details(idea.id, t)}
                </div>
              ))}

              <AddSubtask key={me} me={me} today={today} onAdd={body => send('POST', `/ideas/${idea.id}/subtasks`, body)} />
            </section>
          ))}
        </>
      )}
    </div>
  );
}

export default Tracker;
