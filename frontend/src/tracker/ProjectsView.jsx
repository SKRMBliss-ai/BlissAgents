import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { projectTree, withChildren } from './projects';
import LinksPanel from './LinksPanel';
import ScriptsPanel from './ScriptsPanel';
import { field, button, quiet, danger } from './ui';

const COLOURS = ['#a855f7', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#6366f1'];

function Progress({ tasks }) {
  const done = tasks.filter(t => t.status === 'Done').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-gray-800">
        <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-gray-400">{tasks.length ? `${done}/${tasks.length} done` : 'No tasks'}</span>
    </div>
  );
}

function ProjectHeader({ project, projects, send, onArchived }) {
  const [name, setName] = useState(null);
  const [sub, setSub] = useState('');
  const parent = projects.find(p => p.id === project.parentId);
  return (
    <div className="space-y-3">
      {parent && <p className="text-xs text-gray-500">{parent.name} ›</p>}
      {name === null ? (
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-bold">{project.name}</h2>
          <button type="button" className={quiet} onClick={() => setName(project.name)}>Rename</button>
          <span className="flex gap-1" role="radiogroup" aria-label="Colour">
            {COLOURS.map(c => (
              <button key={c} type="button" role="radio" aria-checked={project.colour === c} aria-label={`Colour ${c}`}
                onClick={() => send('PUT', `/projects/${project.id}`, { colour: c })}
                className={`h-4 w-4 rounded-full ${project.colour === c ? 'ring-2 ring-white ring-offset-2 ring-offset-gray-900' : ''}`} style={{ background: c }} />
            ))}
          </span>
        </div>
      ) : (
        <form className="flex gap-2" onSubmit={async e => { e.preventDefault(); if (await send('PUT', `/projects/${project.id}`, { name })) setName(null); }}>
          <input aria-label="Project name" autoFocus className={`${field} flex-1`} value={name} onChange={e => setName(e.target.value)} />
          <button className={button}>Save</button>
          <button type="button" className={quiet} onClick={() => setName(null)}>Cancel</button>
        </form>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {!project.parentId || projects.filter(p => p.id === project.parentId && p.parentId).length === 0 ? (
          <form className="flex gap-2" onSubmit={async e => {
            e.preventDefault();
            if (sub.trim() && await send('POST', '/projects', { name: sub, parentId: project.id })) setSub('');
          }}>
            <input aria-label="New sub-section" className={field} placeholder="Add a sub-section" value={sub} onChange={e => setSub(e.target.value)} />
            <button className={quiet}><Plus className="inline h-3 w-3" /> Add</button>
          </form>
        ) : null}
        <button type="button" className={`${danger} ml-auto`} onClick={async () => {
          const msg = project.archived ? `Bring back "${project.name}"?` : `Archive "${project.name}"? It is hidden from pickers; its tasks, links and scripts are kept.`;
          if (window.confirm(msg) && await send('PUT', `/projects/${project.id}`, { archived: !project.archived })) onArchived();
        }}>{project.archived ? 'Unarchive' : 'Archive project'}</button>
      </div>
    </div>
  );
}

// Every project in a tree on the left; the chosen project's tasks, links and scripts on the right.
function ProjectsView({ projects, tasks, api, people, me, today, send, statusStyle, onOpenTask, onSetup, settingUp, boards = {}, renderBoard }) {
  const [selected, setSelected] = useState(() => { try { return localStorage.getItem('tracker-project') || ''; } catch { return ''; } });
  const [tabChoice, setTab] = useState('');
  const [newName, setNewName] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const choose = (id) => { setSelected(id); setTab(''); try { localStorage.setItem('tracker-project', id); } catch { /* storage blocked */ } };

  const tree = projectTree(projects, { includeArchived: showArchived });
  const project = projects.find(p => p.id === selected) || tree[0];
  // A studio or the course opens on its board; other projects on their tasks.
  const board = project?.board && Object.hasOwn(boards, project.board) && renderBoard ? project.board : '';
  const tab = tabChoice === 'board' && !board ? 'tasks' : tabChoice || (board ? 'board' : 'tasks');
  const tasksIn = (id) => { const ids = withChildren(projects, id); return tasks.filter(t => t.project && ids.has(t.project.id)); };

  if (projects.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-700 p-8 text-center space-y-3">
        <p className="text-gray-300">No projects yet.</p>
        <p className="text-sm text-gray-500">This creates a project for each board, plus Relationship, Meditation and Breathwork inside Soulful Mind Studio. Existing tasks are kept.</p>
        <button type="button" className={button} disabled={settingUp} onClick={onSetup}>{settingUp ? 'Setting up…' : 'Set up projects'}</button>
      </div>
    );
  }

  const projectTasks = project ? tasksIn(project.id) : [];
  const open = projectTasks.filter(t => t.status !== 'Done');
  const done = projectTasks.filter(t => t.status === 'Done');

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr] items-start">
      <aside className="space-y-3 rounded-2xl bg-gray-950/60 p-3">
        <nav aria-label="Projects">
          <ul className="space-y-0.5">
            {tree.map(p => {
              const n = tasksIn(p.id).filter(t => t.status !== 'Done').length;
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => choose(p.id)} aria-current={project?.id === p.id ? 'true' : undefined}
                    style={{ paddingLeft: `${0.75 + p.depth * 1}rem` }}
                    className={`flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-sm ${project?.id === p.id ? 'bg-purple-500/20 text-white' : 'text-gray-300 hover:bg-gray-800'} ${p.archived ? 'opacity-50' : ''}`}>
                    {p.depth > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-gray-600" />}
                    <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.colour || '#a855f7' }} />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {n > 0 && <span className="text-xs text-gray-500">{n}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <form className="flex gap-2" onSubmit={async e => {
          e.preventDefault();
          if (newName.trim() && await send('POST', '/projects', { name: newName })) setNewName('');
        }}>
          <input aria-label="New project" className={`${field} min-w-0 flex-1`} placeholder="New project" value={newName} onChange={e => setNewName(e.target.value)} />
          <button className={button} aria-label="Add project"><Plus className="h-4 w-4" /></button>
        </form>
        <label className="flex items-center gap-2 text-xs text-gray-500">
          <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Show archived
        </label>
      </aside>

      {project && (
        <section className="space-y-4 rounded-2xl bg-gray-950/60 p-5">
          <ProjectHeader key={project.id} project={project} projects={projects} send={send} onArchived={() => !showArchived && choose('')} />
          <Progress tasks={projectTasks} />
          <div role="tablist" className="flex gap-1 border-b border-gray-800">
            {[...(board ? [['board', board === 'Wisdom Untethered Course' ? 'Course lessons' : 'Video board']] : []), ['tasks', `Tasks (${open.length})`], ['links', `Links & Docs (${(project.links || []).length})`], ['scripts', 'Scripts']].map(([id, label]) => (
              <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === id ? 'border-purple-400 text-white' : 'border-transparent text-gray-400 hover:text-gray-200'}`}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'tasks' && (
            <div className="space-y-4">
              {projectTasks.length === 0 && <p className="text-sm text-gray-500">No tasks in {project.name} yet. Filter the Daily view by this project and add one, or pick this project in a task's panel.</p>}
              {[['Open', open], ['Done', done]].map(([label, list]) => list.length > 0 && (
                <div key={label}>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</h3>
                  <ul className="divide-y divide-gray-800">
                    {list.map(t => (
                      <li key={`${t.ideaId}-${t.id}`}>
                        <button type="button" onClick={() => onOpenTask(t)} className="flex w-full items-center gap-3 py-2 text-left hover:text-purple-200">
                          <span className={`min-w-0 flex-1 truncate text-sm ${t.status === 'Done' ? 'text-gray-500 line-through' : ''}`}>{t.name}</span>
                          {t.project.id !== project.id && <span className="text-xs text-gray-500">{t.project.name}</span>}
                          <span className="text-xs text-gray-400">{t.assignee || 'Unassigned'}</span>
                          <span className={`shrink-0 rounded-full px-2 text-xs ${statusStyle[t.status]}`}>{t.status}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {tab === 'board' && board && renderBoard(board)}
          {tab === 'links' && <LinksPanel project={project} send={send} />}
          {tab === 'scripts' && <ScriptsPanel key={project.id} project={project} api={api} people={people} me={me} today={today} tasks={projectTasks} send={send} />}
        </section>
      )}
    </div>
  );
}

export default ProjectsView;
