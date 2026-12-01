import React, { useState } from 'react';
import { reviewState, REVIEW_STYLE } from '../review';

const QUESTIONS = 9;
const FIRST_CHAPTERS = 2;
// Short titles used in the Awakened Path course.
const LABELS = {
  1: ['Why the mind runs', 'Handling doubt & fear', 'Personal to impersonal', 'Which part to listen to', 'The Observer',
    'Letting go of the past', 'Removing the thorns', 'Let go now or fall', 'The middle way'],
};
export const lessonTitle = (chapter, question) => `Chapter ${chapter} · Q${question}`;

const field = 'rounded-lg bg-gray-950 border border-gray-700 px-2.5 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-400';
const button = 'rounded-lg bg-purple-500 hover:bg-purple-600 px-3 py-1.5 text-sm font-semibold disabled:opacity-50';
const pill = 'inline-block rounded-full px-2 py-0.5 text-xs font-semibold';
const OFF = 'bg-gray-800 text-gray-400';
const DONE = 'bg-emerald-400 text-gray-950';

const isYouTube = (link) => /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\/\S+$/.test(link);

// Where one question has got to, worked out from its saved task.
const stages = (task) => {
  const review = task ? reviewState(task) : 'Not reviewed';
  return {
    script: task?.scriptReady ? 'Ready' : task?.script?.trim() ? 'Draft' : 'Pending',
    review: review === 'Approved' ? 'Reviewed' : review,
    reviewStyle: review === 'Not reviewed' ? OFF : REVIEW_STYLE[review],
    video: task?.stage === 'Video' || task?.stage === 'Published',
    link: task?.stage === 'Published' ? task.link || '' : '',
  };
};

function Details({ lesson, save, onReview }) {
  const { task } = lesson;
  const state = stages(task);
  // null means "show what is saved", so background refreshes never overwrite typing.
  const [script, setScript] = useState(null);
  const [link, setLink] = useState(null);
  const [linkError, setLinkError] = useState('');
  const text = script ?? task?.script ?? '';

  const saveScript = async () => { if (await save({ script })) setScript(null); };

  const publish = async (e) => {
    e.preventDefault();
    const value = link.trim();
    if (value && !isYouTube(value)) return setLinkError('Paste a YouTube address starting with https://');
    setLinkError('');
    if (await save(value ? { link: value, stage: 'Published' } : { link: '', stage: 'Video' })) setLink(null);
  };

  return (
    <div className="space-y-3 border-t border-gray-800 pt-3">
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Script</span>
        <textarea rows={10} className={`${field} w-full`} placeholder="Paste the script here" value={text} onChange={e => setScript(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        {script !== null && script !== (task?.script || '') && <button type="button" className={button} onClick={saveScript}>Save script</button>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(task?.scriptReady)} disabled={!task?.script?.trim()} onChange={e => save({ scriptReady: e.target.checked })} />
          Script ready
        </label>
        <button type="button" className={field} disabled={!task?.script?.trim()} onClick={onReview}>Review script</button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={state.video} disabled={Boolean(state.link)} onChange={e => save({ stage: e.target.checked ? 'Video' : 'Script' })} />
          Video ready
        </label>
      </div>
      <form onSubmit={publish} className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="YouTube link" type="url" className={`${field} flex-1 min-w-48`} placeholder="YouTube link, once published"
            value={link ?? state.link} onChange={e => setLink(e.target.value)} />
          {link !== null && link !== state.link && <button className={button}>Save link</button>}
        </div>
        {linkError && <p role="alert" className="text-sm text-red-300">{linkError}</p>}
      </form>
    </div>
  );
}

// One row per course question: script, review, video, YouTube.
function CoursePipeline({ videos, onSave, onReview }) {
  const [open, setOpen] = useState('');
  const [extra, setExtra] = useState(0);
  const byTitle = new Map();
  // Later entries replace earlier ones, so pass the oldest last.
  for (const video of videos) byTitle.set(video.task.title, video);
  const used = Math.max(FIRST_CHAPTERS, ...videos.map(v => Number(/^Chapter (\d+)/.exec(v.task.title)?.[1]) || 0));
  const chapters = Array.from({ length: used + extra }, (_, c) => ({
    number: c + 1,
    lessons: Array.from({ length: QUESTIONS }, (_, q) => {
      const title = lessonTitle(c + 1, q + 1);
      return { title, question: q + 1, label: LABELS[c + 1]?.[q], ...byTitle.get(title) };
    }),
  }));
  const all = chapters.flatMap(c => c.lessons).map(l => stages(l.task));
  const totals = [
    ['Scripts ready', all.filter(s => s.script === 'Ready').length],
    ['Reviewed', all.filter(s => s.review === 'Reviewed').length],
    ['Videos ready', all.filter(s => s.video).length],
    ['Published', all.filter(s => s.link).length],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {totals.map(([name, count]) => (
          <div key={name} className="rounded-2xl border border-gray-800 bg-gray-950/60 p-3">
            <p className="text-xs text-gray-400">{name}</p>
            <p className="text-xl font-bold">{count}<span className="text-sm text-gray-500"> / {all.length}</span></p>
          </div>
        ))}
      </div>

      {chapters.map(chapter => (
        <section key={chapter.number} className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4 space-y-2">
          <h2 className="font-bold">Chapter {chapter.number}</h2>
          <div className="hidden md:grid grid-cols-12 gap-2 px-3 text-xs font-semibold text-gray-400">
            <span className="col-span-4">Question</span><span className="col-span-2">Script</span><span className="col-span-2">Review</span>
            <span className="col-span-2">Video</span><span className="col-span-2">YouTube</span>
          </div>
          <ul className="space-y-2">
            {chapter.lessons.map(lesson => {
              const state = stages(lesson.task);
              const shown = open === lesson.title;
              return (
                <li key={lesson.title} className="rounded-xl border border-gray-800 bg-gray-900 p-3 space-y-3">
                  <div className="grid grid-cols-2 md:grid-cols-12 items-center gap-2">
                    <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? '' : lesson.title)}
                      className="col-span-2 md:col-span-4 text-left text-sm font-semibold text-purple-300 hover:text-purple-200">
                      {shown ? '▾' : '▸'} Q{lesson.question}{lesson.label && ` · ${lesson.label}`}
                    </button>
                    <span className="md:col-span-2">
                      <span className={`${pill} ${state.script === 'Ready' ? DONE : state.script === 'Draft' ? 'bg-amber-400 text-gray-950' : OFF}`}>Script {state.script.toLowerCase()}</span>
                    </span>
                    <span className="md:col-span-2"><span className={`${pill} ${state.reviewStyle}`}>{state.review}</span></span>
                    <span className="md:col-span-2"><span className={`${pill} ${state.video ? DONE : OFF}`}>{state.video ? 'Video ready' : 'Video pending'}</span></span>
                    <span className="md:col-span-2">
                      {state.link
                        ? <a className={`${pill} ${DONE} underline`} href={state.link} target="_blank" rel="noreferrer">Published ↗</a>
                        : <span className={`${pill} ${OFF}`}>Not published</span>}
                    </span>
                  </div>
                  {shown && <Details lesson={lesson} save={patch => onSave(lesson, patch)} onReview={() => onReview(lesson.ideaId, lesson.task.id)} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <button type="button" className={field} onClick={() => setExtra(extra + 1)}>Add chapter {chapters.length + 1}</button>
    </div>
  );
}

export default CoursePipeline;
