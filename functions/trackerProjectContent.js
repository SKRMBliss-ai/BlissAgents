// Links (Google Docs, NotebookLM, Drive…) and scripts that belong to a tracker project.
// Links live on the project record; scripts have their own collection because they can be long.
const crypto = require('crypto');

const MAX_LINKS = 50;
const MAX_SCRIPT_CHARS = 200000;
const SCRIPT_STATUSES = ['Draft', 'In review', 'Final'];
const LINK_TYPES = ['Google Doc', 'Google Sheet', 'Google Slides', 'Google Drive', 'NotebookLM', 'YouTube', 'Claude', 'Link'];

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Only plain web addresses, so a saved link can never run script in the page.
const webUrl = (v) => {
  if (typeof v !== 'string' || v.trim().length > 2000) return null;
  try {
    const url = new URL(v.trim());
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
};

const guessType = (href) => {
  const { hostname, pathname } = new URL(href);
  if (hostname === 'docs.google.com') {
    if (pathname.startsWith('/spreadsheets')) return 'Google Sheet';
    if (pathname.startsWith('/presentation')) return 'Google Slides';
    return 'Google Doc';
  }
  if (hostname === 'drive.google.com') return 'Google Drive';
  if (hostname === 'notebooklm.google.com') return 'NotebookLM';
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(hostname)) return 'YouTube';
  if (hostname === 'claude.ai') return 'Claude';
  return 'Link';
};

const linkFields = (body = {}, { partial = false } = {}) => {
  const out = {};
  if (!partial || body.url !== undefined) {
    const href = webUrl(body.url);
    if (!href) return { error: 'Enter a full web address starting with https://' };
    out.url = href;
  }
  if (body.title !== undefined || !partial) out.title = clean(body.title, 120);
  if (LINK_TYPES.includes(body.type)) out.type = body.type;
  if (body.note !== undefined) out.note = clean(body.note, 500);
  if (typeof body.pinned === 'boolean') out.pinned = body.pinned;
  return { fields: out };
};

const scriptFields = (body = {}) => {
  const out = {};
  if (body.title !== undefined) out.title = clean(body.title, 200);
  if (SCRIPT_STATUSES.includes(body.status)) out.status = body.status;
  if (typeof body.body === 'string') out.body = body.body.slice(0, MAX_SCRIPT_CHARS);
  if (body.docLink !== undefined) {
    if (body.docLink === '') out.docLink = '';
    else {
      const href = webUrl(body.docLink);
      if (!href) return { error: 'The document link must be a full web address' };
      out.docLink = href;
    }
  }
  return { fields: out };
};

const registerProjectContent = (app, store, handle) => {
  const findProject = async (id) => (await store.listProjects()).find(p => p.id === id);
  const by = (req) => req.user?.name || '';

  // Links ────────────────────────────────────────────────────────────────────
  app.post('/api/tracker/projects/:id/links', handle(async (req, res) => {
    const project = await findProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const { fields, error } = linkFields(req.body);
    if (error) return res.status(400).json({ error });
    if ((project.links || []).length >= MAX_LINKS) return res.status(400).json({ error: `A project can hold ${MAX_LINKS} links` });
    const link = {
      id: crypto.randomUUID(), type: guessType(fields.url), note: '', pinned: false, ...fields,
      title: fields.title || new URL(fields.url).hostname, addedBy: by(req), addedAt: new Date().toISOString(),
    };
    res.status(201).json(await store.mutateProject(project.id, p => ({ ...p, links: [...(p.links || []), link] })));
  }));

  app.put('/api/tracker/projects/:id/links/:linkId', handle(async (req, res) => {
    const project = await findProject(req.params.id);
    if (!project?.links?.some(l => l.id === req.params.linkId)) return res.status(404).json({ error: 'Link not found' });
    const { fields, error } = linkFields(req.body, { partial: true });
    if (error) return res.status(400).json({ error });
    if (fields.url && !LINK_TYPES.includes(req.body.type)) fields.type = guessType(fields.url);
    res.json(await store.mutateProject(project.id, p => ({
      ...p, links: (p.links || []).map(l => (l.id === req.params.linkId ? { ...l, ...fields, title: fields.title ?? l.title } : l)),
    })));
  }));

  app.delete('/api/tracker/projects/:id/links/:linkId', handle(async (req, res) => {
    const project = await findProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    res.json(await store.mutateProject(project.id, p => ({ ...p, links: (p.links || []).filter(l => l.id !== req.params.linkId) })));
  }));

  // Scripts ──────────────────────────────────────────────────────────────────
  app.get('/api/tracker/projects/:id/scripts', handle(async (req, res) => {
    if (!(await findProject(req.params.id))) return res.status(404).json({ error: 'Project not found' });
    const list = await store.listScripts(req.params.id);
    res.json(list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))));
  }));

  app.post('/api/tracker/projects/:id/scripts', handle(async (req, res) => {
    if (!(await findProject(req.params.id))) return res.status(404).json({ error: 'Project not found' });
    const { fields, error } = scriptFields(req.body);
    if (error) return res.status(400).json({ error });
    if (!fields.title) return res.status(400).json({ error: 'Title is required' });
    const now = new Date().toISOString();
    res.status(201).json(await store.createScript({
      projectId: req.params.id, status: 'Draft', body: '', docLink: '', ...fields,
      createdBy: by(req), createdAt: now, updatedBy: by(req), updatedAt: now,
    }));
  }));

  // `baseUpdatedAt` guards against two people overwriting each other's edits.
  app.put('/api/tracker/projects/:id/scripts/:scriptId', handle(async (req, res) => {
    const { fields, error } = scriptFields(req.body);
    if (error) return res.status(400).json({ error });
    if (fields.title === '') return res.status(400).json({ error: 'Title is required' });
    let conflict = false;
    const saved = await store.mutateScript(req.params.scriptId, (s) => {
      if (s.projectId !== req.params.id) return s;
      if (req.body.baseUpdatedAt && fields.body !== undefined && req.body.baseUpdatedAt !== s.updatedAt) {
        conflict = true;
        return s;
      }
      return { ...s, ...fields, updatedBy: by(req), updatedAt: new Date().toISOString() };
    });
    if (!saved || saved.projectId !== req.params.id) return res.status(404).json({ error: 'Script not found' });
    if (conflict) return res.status(409).json({ error: 'Someone changed this script just now. Copy your text, reload, and try again.', script: saved });
    res.json(saved);
  }));

  app.delete('/api/tracker/projects/:id/scripts/:scriptId', handle(async (req, res) => {
    const script = (await store.listScripts(req.params.id)).find(s => s.id === req.params.scriptId);
    if (!script) return res.status(404).json({ error: 'Script not found' });
    await store.removeScript(script.id);
    res.json({ message: 'Deleted' });
  }));
};

module.exports = { registerProjectContent, guessType, webUrl, LINK_TYPES, SCRIPT_STATUSES };
