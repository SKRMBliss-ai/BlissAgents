// Shared idea/sub-task tracker routes, used by both the Cloud Function
// (Firestore store) and the local backend (JSON file store).
// A store provides: list(), create(idea), mutate(id, fn), remove(id),
// saveFile(key, buffer), combine(partKeys, key, contentType), fileSize(key),
// readStream(key, start, end), removeFile(key).
const crypto = require('crypto');

// Uploads arrive in parts because Cloud Run rejects requests over 32 MB.
const PART_BYTES = 8 * 1024 * 1024;
const MAX_PARTS = 256; // 2 GB, enough for raw camera footage
const MAX_IMAGES = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CONTENT_TYPES = { mp4: 'video/mp4', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Cloud Functions has already buffered the body; plain Express has not.
const readBody = async (req) => {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody.length > PART_BYTES ? null : req.rawBody;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= PART_BYTES) chunks.push(chunk);
  }
  return size > PART_BYTES ? null : Buffer.concat(chunks);
};

const imageType = (b) => {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === '\x89PNG') return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
};

const PEOPLE = ['Shruti', 'Sim', 'Rashmi'];
const STATUSES = ['Not started', 'In progress', 'Review needed', 'Reviewed', 'Done'];
const PRIORITIES = ['High', 'Medium', 'Low'];
// A tag needs at least one letter, so "#1" in a title is left alone.
const TAG = /#(?=[\p{N}_-]*\p{L})[\p{L}\p{N}_-]+/gu;
const cleanTags = (list) => [...new Set(list
  .filter(t => typeof t === 'string')
  .map(t => t.toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 30))
  .filter(Boolean)
  .map(t => `#${t}`))].slice(0, 10);
// "Record intro #videorecord" becomes the title "Record intro" with that tag.
const splitTags = (text) => {
  const title = text.replace(TAG, '').replace(/\s+/g, ' ').trim();
  return { title: title || text, tags: cleanTags(text.match(TAG) || []) };
};
const STUDIO_STAGES = ['Script', 'Record', 'Video', 'Published'];
const BOARDS = {
  'Soulful Mind Studio': STUDIO_STAGES,
  'Soulful Breath Studio': STUDIO_STAGES,
  "Rashmi's Work": ['Raw', 'Editing', 'Review', 'Approved'],
};
const STAGE_OWNER = { Record: 'Sim', Video: 'Shruti', Raw: 'Rashmi', Editing: 'Shruti', Review: 'Rashmi' };
const DONE_STAGES = ['Published', 'Approved'];

// Moving a board video on hands it to whoever does that step, as a fresh task for the day.
const moveTo = (task, stage, date) => ({
  ...task,
  stage,
  assignee: STAGE_OWNER[stage] || task.assignee,
  status: DONE_STAGES.includes(stage) ? 'Done' : 'Not started',
  date: date || task.date,
});

const cleanTitle = (v) => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
const isDate = (v) => typeof v === 'string' && (v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v));

const subtaskPatch = (body = {}) => {
  const patch = {};
  if (cleanTitle(body.title)) patch.title = cleanTitle(body.title);
  if (body.assignee === '' || PEOPLE.includes(body.assignee)) patch.assignee = body.assignee;
  if (isDate(body.date)) patch.date = body.date;
  if (STATUSES.includes(body.status)) patch.status = body.status;
  if (PRIORITIES.includes(body.priority)) patch.priority = body.priority;
  if (Array.isArray(body.tags)) patch.tags = cleanTags(body.tags);
  if (typeof body.script === 'string') patch.script = body.script.slice(0, 20000);
  if (typeof body.notes === 'string') patch.notes = body.notes.slice(0, 5000);
  if (body.link === '' || (typeof body.link === 'string' && /^https?:\/\/\S+$/.test(body.link.trim()))) {
    patch.link = body.link.trim().slice(0, 500);
  }
  return patch;
};

const registerTracker = (app, store) => {
  const handle = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      console.error('tracker error:', error);
      res.status(500).json({ error: error.message });
    }
  };

  const mutate = async (req, res, fn) => {
    const idea = await store.mutate(req.params.id, fn);
    if (!idea) return res.status(404).json({ error: 'Idea not found' });
    res.json(idea);
  };

  const mapTask = (req, res, fn) => mutate(req, res, (idea) => ({
    ...idea,
    subtasks: idea.subtasks.map(s => (s.id === req.params.subId ? fn(s, idea) : s)),
  }));

  // Best effort: a leftover file must never block the change the user asked for.
  const dropFiles = (keys) => Promise.all(keys.map(key =>
    store.removeFile(key).catch(e => console.error('tracker file cleanup:', e.message))));
  const fileKeys = (subtasks) => subtasks.filter(Boolean).flatMap(s =>
    [s.recording, s.finalVideo, ...(s.images || [])].filter(Boolean).map(f => f.key));
  const findIdea = async (id) => (await store.list()).find(i => i.id === id);
  const findTask = async (req) => (await findIdea(req.params.id))?.subtasks.find(s => s.id === req.params.subId);

  const fileInfo = (key, req) => ({
    key,
    name: cleanTitle(req.query.name) || key,
    uploadedBy: PEOPLE.includes(req.query.by) ? req.query.by : '',
    uploadedAt: new Date().toISOString(),
  });

  app.get('/api/tracker/ideas', handle(async (req, res) => {
    res.json(await store.list());
  }));

  app.post('/api/tracker/ideas', handle(async (req, res) => {
    const title = cleanTitle(req.body.title);
    if (!title) return res.status(400).json({ error: 'Title is required' });
    const createdBy = PEOPLE.includes(req.body.createdBy) ? req.body.createdBy : '';
    const studio = Object.hasOwn(BOARDS, req.body.studio) ? req.body.studio : '';
    // A board video is an idea holding the one task that moves through the stages.
    let subtasks = [];
    if (studio) {
      const stage = BOARDS[studio][0];
      const { script = '', notes = '', priority = 'Medium' } = subtaskPatch(req.body);
      const named = splitTags(title);
      subtasks = [{
        id: crypto.randomUUID(), title: named.title, tags: named.tags, priority, stage, assignee: STAGE_OWNER[stage] || createdBy, status: 'Not started',
        date: isDate(req.body.date) ? req.body.date : '', script, notes,
      }];
    }
    res.status(201).json(await store.create({
      title, studio, createdBy, createdAt: new Date().toISOString(), subtasks,
    }));
  }));

  app.delete('/api/tracker/ideas/:id', handle(async (req, res) => {
    const idea = await findIdea(req.params.id);
    await store.remove(req.params.id);
    if (idea) await dropFiles(fileKeys(idea.subtasks));
    res.json({ message: 'Deleted' });
  }));

  app.post('/api/tracker/ideas/:id/subtasks', handle(async (req, res) => {
    const patch = subtaskPatch(req.body);
    if (!patch.title) return res.status(400).json({ error: 'Title is required' });
    const named = splitTags(patch.title);
    const subtask = {
      id: crypto.randomUUID(), assignee: '', date: '', status: 'Not started', priority: 'Medium', ...patch,
      title: named.title, tags: cleanTags([...(patch.tags || []), ...named.tags]),
    };
    await mutate(req, res, (idea) => ({ ...idea, subtasks: [...idea.subtasks, subtask] }));
  }));

  app.put('/api/tracker/ideas/:id/subtasks/:subId', handle(async (req, res) => {
    const patch = subtaskPatch(req.body);
    const { stage } = req.body;
    await mapTask(req, res, (s, idea) => {
      const next = { ...s, ...patch };
      return (BOARDS[idea.studio] || []).includes(stage) && stage !== s.stage ? moveTo(next, stage, patch.date) : next;
    });
  }));

  app.delete('/api/tracker/ideas/:id/subtasks/:subId', handle(async (req, res) => {
    let removed;
    await mutate(req, res, (idea) => {
      removed = idea.subtasks.find(s => s.id === req.params.subId);
      return { ...idea, subtasks: idea.subtasks.filter(s => s.id !== req.params.subId) };
    });
    await dropFiles(fileKeys([removed]));
  }));

  // kind=final is the edited video; otherwise it is the recording / raw footage.
  app.post('/api/tracker/ideas/:id/subtasks/:subId/recording', handle(async (req, res) => {
    const { uploadId } = req.query;
    const slot = req.query.kind === 'final' ? 'finalVideo' : 'recording';
    const part = Number(req.query.part);
    const total = Number(req.query.total);
    if (!UUID.test(uploadId) || !Number.isInteger(part) || !Number.isInteger(total)
      || part < 0 || part >= total || total > MAX_PARTS) {
      return res.status(400).json({ error: 'Invalid upload, or the file is larger than 2 GB' });
    }
    if (!await findTask(req)) return res.status(404).json({ error: 'Sub-task not found' });
    const buffer = await readBody(req);
    if (!buffer || !buffer.length) return res.status(413).json({ error: 'Upload part is empty or too large' });
    // MP4 files carry an "ftyp" box at the start.
    if (part === 0 && buffer.toString('latin1', 4, 8) !== 'ftyp') {
      return res.status(400).json({ error: 'Please upload an MP4 file' });
    }

    const partKey = (n) => `${uploadId}.part${n}`;
    await store.saveFile(partKey(part), buffer);
    if (part < total - 1) return res.json({ received: part });

    const video = fileInfo(`${uploadId}.mp4`, req);
    await store.combine(Array.from({ length: total }, (_, n) => partKey(n)), video.key, CONTENT_TYPES.mp4);
    let replaced;
    await mapTask(req, res, (s) => {
      replaced = s[slot];
      const next = { ...s, [slot]: video };
      // Sim's recording arriving is what hands a studio video to the editing step.
      return slot === 'recording' && (s.stage === 'Script' || s.stage === 'Record')
        ? moveTo(next, 'Video', isDate(req.query.date) ? req.query.date : '')
        : next;
    });
    if (replaced) await dropFiles([replaced.key]);
  }));

  app.post('/api/tracker/ideas/:id/subtasks/:subId/images', handle(async (req, res) => {
    const { uploadId } = req.query;
    if (!UUID.test(uploadId)) return res.status(400).json({ error: 'Invalid upload' });
    const task = await findTask(req);
    if (!task) return res.status(404).json({ error: 'Sub-task not found' });
    if ((task.images || []).length >= MAX_IMAGES) return res.status(400).json({ error: `Up to ${MAX_IMAGES} images per video` });
    const buffer = await readBody(req);
    if (!buffer) return res.status(413).json({ error: 'Each image must be under 8 MB' });
    const type = imageType(buffer);
    if (!type) return res.status(400).json({ error: 'Please upload JPG, PNG or WebP images' });
    const image = fileInfo(`${uploadId}.${type}`, req);
    await store.saveFile(image.key, buffer);
    await mapTask(req, res, (s) => ({ ...s, images: [...(s.images || []), image] }));
  }));

  app.delete('/api/tracker/ideas/:id/subtasks/:subId/images/:key', handle(async (req, res) => {
    let removed;
    await mapTask(req, res, (s) => {
      removed = (s.images || []).find(i => i.key === req.params.key);
      return { ...s, images: (s.images || []).filter(i => i.key !== req.params.key) };
    });
    if (removed) await dropFiles([removed.key]);
  }));

  app.get('/api/tracker/files/:key', handle(async (req, res) => {
    const { key } = req.params;
    const [id, ext, extra] = key.split('.');
    const size = !extra && UUID.test(id) && Object.hasOwn(CONTENT_TYPES, ext) ? await store.fileSize(key) : null;
    if (size === null) return res.status(404).json({ error: 'File not found' });
    res.set({ 'Content-Type': CONTENT_TYPES[ext], 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' });
    if (req.query.download !== undefined) {
      res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(cleanTitle(req.query.download) || key)}`);
    }
    // Range support lets the player seek (and Safari play at all).
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    if (range) res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    // Streamed without a length for full downloads, so large files are not capped.
    store.readStream(key, start, end).on('error', () => res.destroy()).pipe(res);
  }));
};

module.exports = { registerTracker };
