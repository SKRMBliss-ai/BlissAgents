const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_PATH = path.join(__dirname, 'data', 'tracker.json');

const LINKS_PATH = path.join(__dirname, 'data', 'tracker-links.json');
const loadLinks = () => (fs.existsSync(LINKS_PATH) ? JSON.parse(fs.readFileSync(LINKS_PATH, 'utf8')) : []);
const saveLinks = (links) => fs.writeFileSync(LINKS_PATH, JSON.stringify(links, null, 2));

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
  listLinks: async () => loadLinks(),
  addLink: async (link) => {
    const created = { id: crypto.randomUUID(), ...link };
    saveLinks([...loadLinks(), created]);
    return created;
  },
  removeLink: async (id) => saveLinks(loadLinks().filter(l => l.id !== id)),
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
