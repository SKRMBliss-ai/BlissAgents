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
