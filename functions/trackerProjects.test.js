const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');
const { registerTracker } = require('./trackerRoutes');
const { migrate } = require('./migrateTrackerProjects');

const memoryStore = (ideas = []) => {
  let projects = [];
  let n = 0;
  const id = () => `id${++n}`;
  return {
    ideas, get projects() { return projects; },
    list: async () => ideas.map(i => ({ ...i })),
    create: async (i) => { const x = { id: id(), ...i }; ideas.push(x); return x; },
    mutate: async (iid, fn) => {
      const idx = ideas.findIndex(i => i.id === iid);
      if (idx === -1) return null;
      const { id: _x, ...data } = ideas[idx];
      ideas[idx] = { id: iid, ...fn(data) };
      return ideas[idx];
    },
    remove: async () => {},
    listProjects: async () => projects.map(p => ({ ...p })),
    createProject: async (p) => { const x = { id: id(), ...p }; projects.push(x); return x; },
    mutateProject: async (pid, fn) => {
      const idx = projects.findIndex(p => p.id === pid);
      if (idx === -1) return null;
      projects[idx] = { ...fn(projects[idx]), id: pid };
      return projects[idx];
    },
    removeProject: async (pid) => { projects = projects.filter(p => p.id !== pid); },
    scripts: [],
    async listScripts(pid) { return this.scripts.filter(x => x.projectId === pid).map(x => ({ ...x })); },
    async createScript(x) { const y = { id: id(), ...x }; this.scripts.push(y); return y; },
    async mutateScript(sid, fn) {
      const idx = this.scripts.findIndex(x => x.id === sid);
      if (idx === -1) return null;
      this.scripts[idx] = { ...fn(this.scripts[idx]), id: sid };
      return this.scripts[idx];
    },
    async removeScript(sid) { this.scripts = this.scripts.filter(x => x.id !== sid); },
  };
};

const serve = async (store) => {
  const app = express();
  app.use(express.json());
  registerTracker(app, store);
  const server = await new Promise(r => { const s = http.createServer(app).listen(0, () => r(s)); });
  const base = `http://localhost:${server.address().port}/api/tracker`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { call, close: () => server.close() };
};

test('seed creates boards and Soulful Mind Studio sub-sections, and is idempotent', async () => {
  const store = memoryStore();
  const { call, close } = await serve(store);
  const first = await call('POST', '/projects/seed');
  assert.deepStrictEqual(first.body.createdProjects.map(n => n.split(' > ').pop()).sort(), ['Breathwork', 'Meditation', "Rashmi's Work", 'Relationship', 'Soulful Breath Studio', 'Soulful Mind Studio', 'Wisdom Untethered Course'].sort());
  const studio = store.projects.find(p => p.name === 'Soulful Mind Studio');
  assert.strictEqual(store.projects.filter(p => p.parentId === studio.id).length, 3);
  const again = await call('POST', '/projects/seed');
  assert.deepStrictEqual(again.body.createdProjects, []);
  assert.strictEqual(store.projects.length, 7);
  close();
});

test('create validates name, parent, loops and duplicates', async () => {
  const store = memoryStore();
  const { call, close } = await serve(store);
  assert.strictEqual((await call('POST', '/projects', { name: '  ' })).status, 400);
  assert.strictEqual((await call('POST', '/projects', { name: 'X', parentId: 'nope' })).status, 400);
  const a = (await call('POST', '/projects', { name: 'Mind Gym Meditation Course' })).body;
  const b = (await call('POST', '/projects', { name: 'Week 1', parentId: a.id })).body;
  const dup = await call('POST', '/projects', { name: 'mind gym meditation course' });
  assert.strictEqual(dup.status, 200);
  assert.strictEqual(dup.body.id, a.id);
  assert.strictEqual((await call('PUT', `/projects/${a.id}`, { parentId: b.id })).status, 400);
  const c = (await call('POST', '/projects', { name: 'Day 1', parentId: b.id })).body;
  assert.strictEqual((await call('POST', '/projects', { name: 'Too deep', parentId: c.id })).status, 400);
  close();
});

test('delete refuses projects that hold tasks or sub-sections; archive keeps them', async () => {
  const store = memoryStore([{ id: 'i1', title: 'Script', studio: '', subtasks: [] }]);
  const { call, close } = await serve(store);
  const p = (await call('POST', '/projects', { name: 'Relationship Course' })).body;
  const child = (await call('POST', '/projects', { name: 'Module 1', parentId: p.id })).body;
  assert.strictEqual((await call('DELETE', `/projects/${p.id}`)).status, 409);
  assert.strictEqual((await call('PUT', '/ideas/i1/project', { projectId: child.id })).body.projectId, child.id);
  assert.strictEqual((await call('DELETE', `/projects/${child.id}`)).status, 409);
  assert.strictEqual((await call('PUT', `/projects/${child.id}`, { archived: true })).body.archived, true);
  assert.strictEqual(store.ideas[0].title, 'Script');
  close();
});

test('migration files board ideas, leaves others and existing fields untouched', async () => {
  const original = [
    { id: 'a', title: 'Breath video', studio: 'Soulful Breath Studio', subtasks: [{ id: 's', title: 'Record', status: 'In progress' }] },
    { id: 'b', title: 'Daily thing', studio: '', daily: true, subtasks: [] },
    { id: 'c', title: 'Already filed', studio: 'Soulful Mind Studio', projectId: 'keep', subtasks: [] },
  ];
  const store = memoryStore(structuredClone(original));
  const dry = await migrate(store, { log: () => {} });
  assert.strictEqual(dry.filedIdeas, 1);
  assert.deepStrictEqual(store.ideas, original);
  assert.strictEqual(store.projects.length, 0);
  const applied = await migrate(store, { apply: true, log: () => {} });
  assert.strictEqual(applied.filedIdeas, 1);
  const breath = store.projects.find(p => p.name === 'Soulful Breath Studio');
  assert.deepStrictEqual(store.ideas[0], { ...original[0], projectId: breath.id });
  assert.deepStrictEqual(store.ideas[1], original[1]);
  assert.deepStrictEqual(store.ideas[2], original[2]);
  const again = await migrate(store, { apply: true, log: () => {} });
  assert.strictEqual(again.createdProjects.length, 0);
  assert.strictEqual(again.filedIdeas, 0);
});

test('a new daily task can be filed into a project; unknown projects are ignored', async () => {
  const store = memoryStore();
  const { call, close } = await serve(store);
  const p = (await call('POST', '/projects', { name: 'Mind Gym Meditation Course' })).body;
  const ok = await call('POST', '/ideas', { daily: true, title: 'Record intro', assignee: 'Sim', projectId: p.id });
  assert.strictEqual(ok.body.projectId, p.id);
  const bad = await call('POST', '/ideas', { daily: true, title: 'Other', assignee: 'Sim', projectId: 'nope' });
  assert.strictEqual(bad.body.projectId, undefined);
  close();
});

test('links: add, detect type, refuse unsafe URLs, edit, pin, delete', async () => {
  const store = memoryStore();
  const { call, close } = await serve(store);
  const p = (await call('POST', '/projects', { name: 'Relationship Course' })).body;
  assert.strictEqual((await call('POST', `/projects/${p.id}/links`, { url: 'javascript:alert(1)' })).status, 400);
  assert.strictEqual((await call('POST', `/projects/${p.id}/links`, { url: 'docs.google.com/x' })).status, 400);
  const nb = (await call('POST', `/projects/${p.id}/links`, { url: 'https://notebooklm.google.com/notebook/abc', title: 'Research' })).body.links[0];
  assert.strictEqual(nb.type, 'NotebookLM');
  const doc = (await call('POST', `/projects/${p.id}/links`, { url: 'https://docs.google.com/spreadsheets/d/1/edit' })).body.links[1];
  assert.strictEqual(doc.type, 'Google Sheet');
  assert.strictEqual(doc.title, 'docs.google.com');
  const edited = (await call('PUT', `/projects/${p.id}/links/${nb.id}`, { pinned: true, note: 'Main notes' })).body.links[0];
  assert.deepStrictEqual([edited.pinned, edited.note, edited.title, edited.url], [true, 'Main notes', 'Research', nb.url]);
  assert.strictEqual((await call('DELETE', `/projects/${p.id}`)).status, 409);
  const left = (await call('DELETE', `/projects/${p.id}/links/${doc.id}`)).body.links;
  assert.deepStrictEqual(left.map(l => l.id), [nb.id]);
  assert.strictEqual((await call('PUT', `/projects/${p.id}/links/nope`, { note: 'x' })).status, 404);
  close();
});

test('scripts: create, edit with conflict check, stay in their project, delete; tasks can point at one', async () => {
  const store = memoryStore();
  const { call, close } = await serve(store);
  const p = (await call('POST', '/projects', { name: 'Mind Gym Meditation Course' })).body;
  const other = (await call('POST', '/projects', { name: 'Other' })).body;
  assert.strictEqual((await call('POST', `/projects/${p.id}/scripts`, { title: '' })).status, 400);
  const sc = (await call('POST', `/projects/${p.id}/scripts`, { title: 'Intro', body: 'Breathe in.' })).body;
  assert.strictEqual(sc.status, 'Draft');
  const saved = (await call('PUT', `/projects/${p.id}/scripts/${sc.id}`, { body: 'Breathe in. Hold.', status: 'Final', baseUpdatedAt: sc.updatedAt })).body;
  assert.deepStrictEqual([saved.body, saved.status], ['Breathe in. Hold.', 'Final']);
  const stale = await call('PUT', `/projects/${p.id}/scripts/${sc.id}`, { body: 'Old edit', baseUpdatedAt: 'old' });
  assert.strictEqual(stale.status, 409);
  assert.strictEqual(store.scripts[0].body, 'Breathe in. Hold.');
  assert.strictEqual((await call('PUT', `/projects/${other.id}/scripts/${sc.id}`, { title: 'Hijack' })).status, 404);
  assert.strictEqual((await call('GET', `/projects/${other.id}/scripts`)).body.length, 0);
  const task = (await call('POST', '/ideas', { daily: true, title: 'Record: Intro', assignee: 'Sim', projectId: p.id, scriptId: sc.id })).body;
  assert.strictEqual(task.scriptId, sc.id);
  const wrong = (await call('POST', '/ideas', { daily: true, title: 'x', assignee: 'Sim', projectId: other.id, scriptId: sc.id })).body;
  assert.strictEqual(wrong.scriptId, undefined);
  assert.strictEqual((await call('DELETE', `/projects/${p.id}/scripts/${sc.id}`)).status, 200);
  assert.strictEqual(store.scripts.length, 0);
  close();
});

test('boards are linked to their project, keep working after a rename, and new board videos are filed', async () => {
  const store = memoryStore([
    { id: 'c1', title: 'Lesson 1', studio: 'Wisdom Untethered Course', subtasks: [{ id: 't1', title: 'Lesson 1', script: 'keep me' }] },
  ]);
  // A project made before boards were linked: found by name, then tagged.
  await store.createProject({ name: 'Wisdom Untethered Course', parentId: '' });
  const first = await migrate(store, { apply: true, log: () => {} });
  assert.ok(first.linkedBoards.includes('Wisdom Untethered Course'));
  const course = store.projects.find(p => p.name === 'Wisdom Untethered Course');
  assert.strictEqual(course.board, 'Wisdom Untethered Course');
  assert.strictEqual(store.ideas[0].projectId, course.id);
  assert.strictEqual(store.ideas[0].subtasks[0].script, 'keep me');
  for (const name of ['Soulful Mind Studio', 'Soulful Breath Studio', "Rashmi's Work"]) {
    assert.strictEqual(store.projects.filter(p => p.board === name).length, 1, name);
  }

  // Renaming a board's project does not make the migration create a second one.
  store.projects.find(p => p.board === 'Soulful Breath Studio').name = 'Breath Studio';
  const again = await migrate(store, { apply: true, log: () => {} });
  assert.deepStrictEqual(again.createdProjects.filter(n => !n.includes('>')), []);
  assert.deepStrictEqual(again.linkedBoards, []);

  const { call, close } = await serve(store);
  try {
    const breath = store.projects.find(p => p.board === 'Soulful Breath Studio');
    const made = await call('POST', '/ideas', { title: 'Box breathing', studio: 'Soulful Breath Studio', createdBy: 'Sim' });
    assert.strictEqual(made.status, 201);
    assert.strictEqual(made.body.projectId, breath.id);
  } finally { close(); }
});
