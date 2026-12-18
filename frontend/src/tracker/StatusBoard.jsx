import { useState } from 'react';
import { ProjectChip } from './ProjectSelect';

// Columns of the status board. "Review" holds both review statuses.
const LANES = [
  { id: 'new', label: 'New', statuses: ['Not started'], drop: 'Not started' },
  { id: 'progress', label: 'In progress', statuses: ['In progress'], drop: 'In progress' },
  { id: 'review', label: 'Review', statuses: ['Review needed', 'Reviewed'], drop: 'Review needed' },
  { id: 'done', label: 'Done', statuses: ['Done'], drop: 'Done' },
];
const LANE_STYLE = {
  new: 'border-gray-600',
  progress: 'border-amber-400',
  review: 'border-rose-400',
  done: 'border-emerald-400',
};
const DONE_DAYS = 14;

const recentDone = (t, today) => {
  if (t.status !== 'Done') return true;
  if (!t.date) return false;
  const age = (new Date(`${today}T12:00:00`) - new Date(`${t.date}T12:00:00`)) / 86400000;
  return age <= DONE_DAYS;
};

function Card({ task, project, statusStyle, onOpen, onDragStart }) {
  return (
    <li draggable onDragStart={onDragStart}
      className="cursor-grab rounded-xl border border-gray-800 bg-gray-900 p-3 shadow-sm transition hover:border-purple-400 active:cursor-grabbing">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <span className="line-clamp-2 break-words text-sm">{task.name}</span>
        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          <ProjectChip project={project} />
          {task.priority === 'High' && <span className="rounded-full bg-red-500/20 px-2 text-xs text-red-300">High</span>}
          {task.status === 'Reviewed' && <span className={`rounded-full px-2 text-xs ${statusStyle.Reviewed}`}>Reviewed</span>}
          {task.date && <span className="text-xs text-gray-500">{task.date.slice(5)}</span>}
        </span>
      </button>
    </li>
  );
}

// People down the side, statuses across the top. Drag a card to change its status,
// or open it to change anything else.
function StatusBoard({ tasks, people, me, today, projectFor, statusStyle, onStatus, onOpen }) {
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const rows = [me, ...people.filter(p => p !== me), ''].filter(p => p || tasks.some(t => !t.assignee));
  const shown = tasks.filter(t => recentDone(t, today));

  const drop = (lane, person) => (e) => {
    e.preventDefault();
    setOver(null);
    const task = dragging;
    setDragging(null);
    if (!task) return;
    const patch = {};
    if (!lane.statuses.includes(task.status)) patch.status = lane.drop;
    if (person !== task.assignee) patch.assignee = person;
    if (patch.status === 'Done' && !task.date) patch.date = today;
    if (Object.keys(patch).length) onStatus(task, patch);
  };

  return (
    <div className="space-y-6">
      <p className="text-xs text-gray-500">Drag a card to another column or person. Done shows the last {DONE_DAYS} days.</p>
      {rows.map(person => {
        const mine = shown.filter(t => (t.assignee || '') === person);
        const open = mine.filter(t => t.status !== 'Done').length;
        return (
          <section key={person || 'none'} aria-label={person || 'Unassigned'}>
            <h2 className="mb-2 flex items-baseline gap-3 font-bold">
              {person || 'Unassigned'}
              <span className="text-xs font-normal text-gray-500">{open} open</span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {LANES.map(lane => {
                const cards = mine.filter(t => lane.statuses.includes(t.status));
                const key = `${person}|${lane.id}`;
                return (
                  <div key={lane.id}
                    onDragOver={e => { e.preventDefault(); setOver(key); }}
                    onDragLeave={() => setOver(o => (o === key ? null : o))}
                    onDrop={drop(lane, person)}
                    className={`min-h-24 rounded-2xl border-t-4 bg-gray-950/60 p-3 transition ${LANE_STYLE[lane.id]} ${over === key ? 'ring-2 ring-purple-400' : ''}`}>
                    <h3 className="mb-2 flex justify-between text-xs font-semibold uppercase tracking-wide text-gray-400">
                      {lane.label}<span>{cards.length || ''}</span>
                    </h3>
                    <ul className="space-y-2">
                      {cards.map(t => (
                        <Card key={`${t.ideaId}-${t.id}`} task={t} project={projectFor(t)} statusStyle={statusStyle}
                          onOpen={() => onOpen(t)}
                          onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDragging(t); }} />
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export default StatusBoard;
