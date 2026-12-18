// Script review state, worked out from what is saved on a task.
const PRESENT_MS = 60000;

export const currentVersion = (task) => task.versions?.at(-1)?.id || 'original';

// People who have the review workspace open right now.
export const activeReviewers = (task) => Object.entries(task.reviewing || {})
  .filter(([, at]) => Date.now() - Date.parse(at) < PRESENT_MS)
  .map(([name]) => name);

// Each person's latest word on the script as it reads now.
export const currentVerdicts = (task) => {
  const latest = {};
  for (const r of task.reviews || []) if (r.versionId === currentVersion(task)) latest[r.by] = r;
  return Object.values(latest);
};

export const reviewState = (task) => {
  const verdicts = currentVerdicts(task).map(r => r.verdict);
  if (verdicts.includes('Changes requested')) return 'Changes requested';
  if (verdicts.includes('Started')) return 'In review';
  if (verdicts.includes('Approved')) return 'Approved';
  if (activeReviewers(task).length) return 'In review';
  return task.reviews?.length ? 'Changed since last review' : 'Not reviewed';
};

export const REVIEW_STYLE = {
  'Not reviewed': 'bg-gray-700 text-white',
  'In review': 'bg-amber-400 text-gray-950',
  'Changes requested': 'bg-rose-400 text-gray-950',
  Approved: 'bg-emerald-400 text-gray-950',
  'Changed since last review': 'bg-sky-300 text-gray-950',
};

export const REVIEW_PRIORITIES = ['Review first', 'Normal', 'Can wait'];
export const OVERDUE_DAYS = 7;

// A script needs review until someone approves it or asks for changes, for the
// text as it reads now. Scripts already recorded no longer need one.
export const needsReview = (task) => ['Script', 'ScriptReview', 'Record'].includes(task.stage) && Boolean(task.script?.trim())
  && !currentVerdicts(task).some(r => r.verdict !== 'Started');

// Whole days since the oldest change nobody has decided on. Editing an unreviewed
// script does not restart the clock.
export const daysWaiting = (task) => {
  const decided = new Set((task.reviews || []).filter(r => r.verdict !== 'Started').map(r => r.versionId));
  const versions = task.versions || [];
  const lastDecided = versions.reduce((found, v, i) => (decided.has(v.id) ? i : found), -1);
  const since = versions[lastDecided + 1]?.at || task.createdAt;
  return since ? Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 86400000)) : 0;
};

export const isOverdue = (task) => needsReview(task) && daysWaiting(task) >= OVERDUE_DAYS;

// Overdue first, then by review priority, then whatever has waited longest.
export const byUrgency = (a, b) => isOverdue(b) - isOverdue(a)
  || REVIEW_PRIORITIES.indexOf(a.reviewPriority || 'Normal') - REVIEW_PRIORITIES.indexOf(b.reviewPriority || 'Normal')
  || daysWaiting(b) - daysWaiting(a);

// Who has to act to move a video on, and who it goes to after that.
export const HANDOFF = {
  Script: { does: 'prepare the script', next: 'ScriptReview', action: 'Send to review' },
  ScriptReview: { does: 'review the script', next: 'Record', person: 'Sim', then: 'records the MP4' },
  Record: { does: 'record the MP4', next: 'Video', person: 'Shruti', then: 'makes the video' },
  Video: { does: 'make the video and publish it', next: 'Published' },
};

const sentences = (text) => text.split(/(?<=[.!?।])\s+|\n+/).filter(s => s.trim());

// Sentence-by-sentence comparison of two versions (longest common subsequence).
export const diff = (before, after) => {
  const a = sentences(before);
  const b = sentences(after);
  const common = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ type: 'same', text: a[i] }); i++; j++; }
    else if (i < a.length && (j >= b.length || common[i + 1][j] >= common[i][j + 1])) out.push({ type: 'removed', text: a[i++] });
    else out.push({ type: 'added', text: b[j++] });
  }
  return out;
};
