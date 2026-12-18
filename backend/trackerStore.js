const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_PATH = path.join(__dirname, 'data', 'tracker.json');

const PROJECTS_PATH = path.join(__dirname, 'data', 'tracker-projects.json');
const loadProjects = () => (fs.existsSync(PROJECTS_PATH) ? JSON.parse(fs.readFileSync(PROJECTS_PATH, 'utf8')) : []);
const saveProjects = (p) => fs.writeFileSync(PROJECTS_PATH, JSON.stringify(p, null, 2));

const SCRIPTS_PATH = path.join(__dirname, 'data', 'tracker-scripts.json');
const loadScripts = () => (fs.existsSync(SCRIPTS_PATH) ? JSON.parse(fs.readFileSync(SCRIPTS_PATH, 'utf8')) : []);
const saveScripts = (x) => fs.writeFileSync(SCRIPTS_PATH, JSON.stringify(x, null, 2));

const FILES_DIR = path.join(__dirname, 'data', 'tracker-recordings');
const filePath = (key) => path.join(FILES_DIR, path.basename(key));

const load = () => (fs.existsSync(DATA_PATH) ? JSON.parse(fs.readFileSync(DATA_PATH, 'utf8')) : []);
const save = (ideas) => fs.writeFileSync(DATA_PATH, JSON.stringify(ideas, null, 2));

module.exports = {
  list: async () => load(),
  create: async (idea) => {
    const created = { id: crypto.randomUUID(), ...idea };
    save([created, ...load()]);
    return created;
  },
  mutate: async (id, fn) => {
    const ideas = load();
    const idx = ideas.findIndex(i => i.id === id);
    if (idx === -1) return null;
    ideas[idx] = fn(ideas[idx]);
    save(ideas);
    return ideas[idx];
  },
  remove: async (id) => save(load().filter(i => i.id !== id)),
  listProjects: async () => loadProjects().sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name)),
  createProject: async (project) => {
    const created = { id: crypto.randomUUID(), ...project };
    saveProjects([...loadProjects(), created]);
    return created;
  },
  mutateProject: async (id, fn) => {
    const all = loadProjects();
    const idx = all.findIndex(p => p.id === id);
    if (idx === -1) return null;
    all[idx] = { ...fn(all[idx]), id };
    saveProjects(all);
    return all[idx];
  },
  removeProject: async (id) => saveProjects(loadProjects().filter(p => p.id !== id)),
  listScripts: async (projectId) => loadScripts().filter(x => x.projectId === projectId),
  createScript: async (script) => {
    const created = { id: crypto.randomUUID(), ...script };
    saveScripts([...loadScripts(), created]);
    return created;
  },
  mutateScript: async (id, fn) => {
    const all = loadScripts();
    const idx = all.findIndex(x => x.id === id);
    if (idx === -1) return null;
    all[idx] = { ...fn(all[idx]), id };
    saveScripts(all);
    return all[idx];
  },
  removeScript: async (id) => saveScripts(loadScripts().filter(x => x.id !== id)),
  saveFile: async (key, buffer) => {
    fs.mkdirSync(FILES_DIR, { recursive: true });
    fs.writeFileSync(filePath(key), buffer);
  },
  combine: async (partKeys, key) => {
    fs.writeFileSync(filePath(key), Buffer.alloc(0));
    for (const part of partKeys) fs.appendFileSync(filePath(key), fs.readFileSync(filePath(part)));
    for (const part of partKeys) fs.rmSync(filePath(part), { force: true });
  },
  fileSize: async (key) => (fs.existsSync(filePath(key)) ? fs.statSync(filePath(key)).size : null),
  readStream: (key, start, end) => fs.createReadStream(filePath(key), { start, end }),
  removeFile: async (key) => fs.rmSync(filePath(key), { force: true }),
};
