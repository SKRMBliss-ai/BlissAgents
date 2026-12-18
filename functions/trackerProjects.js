// Projects for the work tracker (phase 2). A project can sit inside another one
// (Soulful Mind Studio > Meditation), and an idea points at its project with a
// `projectId`. Everything here is additive: existing ideas and tasks are never
// rewritten except to add that one field, and nothing is deleted implicitly.
const crypto = require('crypto');

const MAX_DEPTH = 3;
const COLOUR = /^#[0-9a-f]{6}$/i;
const DEFAULT_COLOURS = ['#a855f7', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#6366f1'];

// Top-level projects that mirror today's boards, and the sub-sections asked for.
const buildSeed = (boardNames) => [
  ...boardNames.map(name => ({ name })),
  { name: 'Relationship', parent: 'Soulful Mind Studio' },
  { name: 'Meditation', parent: 'Soulful Mind Studio' },
  { name: 'Breathwork', parent: 'Soulful Mind Studio' },
];

const clean = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

const depthOf = (projects, id) => {
  let depth = 0;
  for (let cur = projects.find(p => p.id === id); cur; cur = projects.find(p => p.id === cur.parentId)) {
    if (++depth > 20) break;
  }
  return depth;
};

// True when `id` sits at or below `ancestorId`.
const isInside = (projects, id, ancestorId) => {
  for (let cur = projects.find(p => p.id === id), n = 0; cur && n < 20; cur = projects.find(p => p.id === cur.parentId), n++) {
    if (cur.id === ancestorId) return true;
  }
  return false;
};

const registerProjects = (app, store, { boardNames = [] } = {}) => {
  const handle = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (error) {
      console.error('tracker projects error:', error);
      res.status(500).json({ error: error.message });
    }
  };

  const fieldsFrom = (body = {}) => {
    const patch = {};
    if (clean(body.name, 80)) patch.name = clean(body.name, 80);
    if (typeof body.colour === 'string' && COLOUR.test(body.colour)) patch.colour = body.colour.toLowerCase();
    if (typeof body.icon === 'string') patch.icon = [...body.icon.trim()].slice(0, 2).join('');
    if (Number.isFinite(body.order)) patch.order = Math.trunc(body.order);
    if (typeof body.archived === 'boolean') patch.archived = body.archived;
    if (typeof body.description === 'string') patch.description = body.description.slice(0, 1000);
    return patch;
  };

  // Validates a parent choice: it must exist, and the result may not be a loop or too deep.
  const parentError = (projects, parentId, selfId) => {
    if (!parentId) return null;
    if (!projects.some(p => p.id === parentId)) return 'Parent project not found';
    if (selfId && isInside(projects, parentId, selfId)) return 'A project cannot sit inside itself';
    if (depthOf(projects, parentId) >= MAX_DEPTH) return `Projects can only be nested ${MAX_DEPTH} levels deep`;
    return null;
  };

  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

  const createOne = async (projects, { name, parentId = '', ...rest }) => {
    const existing = projects.find(p => (p.parentId || '') === parentId && sameName(p.name, name));
    if (existing) return { project: existing, created: false };
    const siblings = projects.filter(p => (p.parentId || '') === parentId);
    const project = await store.createProject({
      name, parentId,
      colour: rest.colour || DEFAULT_COLOURS[projects.length % DEFAULT_COLOURS.length],
      icon: rest.icon || '',
      description: rest.description || '',
      order: Number.isFinite(rest.order) ? rest.order : siblings.length,
      archived: false,
      createdAt: new Date().toISOString(),
    });
    projects.push(project);
    return { project, created: true };
  };

  require('./trackerProjectContent').registerProjectContent(app, store, handle);

  app.get('/api/tracker/projects', handle(async (req, res) => {
    res.json(await store.listProjects());
  }));

  app.post('/api/tracker/projects', handle(async (req, res) => {
    const patch = fieldsFrom(req.body);
    if (!patch.name) return res.status(400).json({ error: 'Name is required' });
    const projects = await store.listProjects();
    const parentId = typeof req.body.parentId === 'string' ? req.body.parentId : '';
    const bad = parentError(projects, parentId);
    if (bad) return res.status(400).json({ error: bad });
    const { project, created } = await createOne(projects, { ...patch, parentId });
    res.status(created ? 201 : 200).json(project);
  }));

  app.put('/api/tracker/projects/:id', handle(async (req, res) => {
    const projects = await store.listProjects();
    if (!projects.some(p => p.id === req.params.id)) return res.status(404).json({ error: 'Project not found' });
    const patch = fieldsFrom(req.body);
    if (typeof req.body.parentId === 'string') {
      const bad = parentError(projects.filter(p => p.id !== req.params.id), req.body.parentId, req.params.id)
        || (req.body.parentId && isInside(projects, req.body.parentId, req.params.id) ? 'A project cannot sit inside itself' : null);
      if (bad) return res.status(400).json({ error: bad });
      patch.parentId = req.body.parentId;
    }
    const dupe = projects.find(p => p.id !== req.params.id
      && (p.parentId || '') === (patch.parentId ?? projects.find(x => x.id === req.params.id).parentId ?? '')
      && patch.name && sameName(p.name, patch.name));
    if (dupe) return res.status(409).json({ error: 'A project with that name already exists here' });
    res.json(await store.mutateProject(req.params.id, (p) => ({ ...p, ...patch })));
  }));

  // Deleting is only allowed for an empty project; otherwise archive it, which hides it but keeps everything.
  app.delete('/api/tracker/projects/:id', handle(async (req, res) => {
    const [projects, ideas] = await Promise.all([store.listProjects(), store.list()]);
    if (!projects.some(p => p.id === req.params.id)) return res.status(404).json({ error: 'Project not found' });
    if (projects.some(p => p.parentId === req.params.id)) {
      return res.status(409).json({ error: 'This project has sub-sections. Move or archive them first.' });
    }
    if (ideas.some(i => i.projectId === req.params.id)) {
      return res.status(409).json({ error: 'This project still has tasks. Archive it instead to keep them.' });
    }
    const project = projects.find(p => p.id === req.params.id);
    if ((project.links || []).length || (await store.listScripts(req.params.id)).length) {
      return res.status(409).json({ error: 'This project still has links or scripts. Archive it instead to keep them.' });
    }
    await store.removeProject(req.params.id);
    res.json({ message: 'Deleted' });
  }));

  // Files an idea (and so its tasks) under a project. An empty id takes it out again.
  app.put('/api/tracker/ideas/:id/project', handle(async (req, res) => {
    const projectId = typeof req.body.projectId === 'string' ? req.body.projectId : null;
    if (projectId === null) return res.status(400).json({ error: 'projectId is required' });
    if (projectId && !(await store.listProjects()).some(p => p.id === projectId)) {
      return res.status(400).json({ error: 'Project not found' });
    }
    const idea = await store.mutate(req.params.id, (i) => ({ ...i, projectId }));
    if (!idea) return res.status(404).json({ error: 'Idea not found' });
    res.json(idea);
  }));

  // Creates the projects that mirror today's boards plus the sub-sections, and files
  // board ideas under them. Additive and safe to run repeatedly. ?dryRun=true reports only.
  app.post('/api/tracker/projects/seed', handle(async (req, res) => {
    const { migrate } = require('./migrateTrackerProjects');
    const report = await migrate(store, { apply: req.query.dryRun !== 'true', log: () => {} });
    res.json({ ...report, projects: await store.listProjects() });
  }));
};

module.exports = { registerProjects, buildSeed, newId: () => crypto.randomUUID() };
