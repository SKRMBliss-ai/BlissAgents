const { getFirestore } = require('firebase-admin/firestore');

const { getStorage } = require('firebase-admin/storage');

const ideas = () => getFirestore().collection('trackerIdeas');
const projects = () => getFirestore().collection('trackerProjects');
const scripts = () => getFirestore().collection('trackerScripts');
const bucket = () => getStorage().bucket();
const fileAt = (key) => bucket().file(`tracker-recordings/${key}`);

module.exports = {
  list: async () => {
    const snap = await ideas().orderBy('createdAt', 'desc').get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  },
  create: async (idea) => {
    const ref = await ideas().add(idea);
    return { id: ref.id, ...idea };
  },
  // A transaction so two people editing the same idea don't overwrite each other.
  mutate: (id, fn) => getFirestore().runTransaction(async (tx) => {
    const ref = ideas().doc(id);
    const doc = await tx.get(ref);
    if (!doc.exists) return null;
    const next = fn(doc.data());
    tx.set(ref, next);
    return { id, ...next };
  }),
  remove: (id) => ideas().doc(id).delete(),
  listProjects: async () => {
    const snap = await projects().get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
  },
  createProject: async (project) => {
    const ref = await projects().add(project);
    return { id: ref.id, ...project };
  },
  mutateProject: (id, fn) => getFirestore().runTransaction(async (tx) => {
    const ref = projects().doc(id);
    const doc = await tx.get(ref);
    if (!doc.exists) return null;
    const { id: _ignored, ...next } = fn({ id, ...doc.data() });
    tx.set(ref, next);
    return { id, ...next };
  }),
  removeProject: (id) => projects().doc(id).delete(),
  listScripts: async (projectId) => {
    const snap = await scripts().where('projectId', '==', projectId).get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  },
  createScript: async (script) => {
    const ref = await scripts().add(script);
    return { id: ref.id, ...script };
  },
  mutateScript: (id, fn) => getFirestore().runTransaction(async (tx) => {
    const ref = scripts().doc(id);
    const doc = await tx.get(ref);
    if (!doc.exists) return null;
    const { id: _ignored, ...next } = fn({ id, ...doc.data() });
    tx.set(ref, next);
    return { id, ...next };
  }),
  removeScript: (id) => scripts().doc(id).delete(),
  saveFile: (key, buffer) => fileAt(key).save(buffer, { resumable: false }),
  combine: async (partKeys, key, contentType) => {
    const used = partKeys.map(fileAt);
    let parts = used;
    // Cloud Storage joins at most 32 files at once, so large uploads are joined in rounds.
    for (let round = 0; parts.length > 32; round++) {
      const next = [];
      for (let i = 0; i < parts.length; i += 32) {
        const joined = fileAt(`${key}.join${round}-${next.length}`);
        await bucket().combine(parts.slice(i, i + 32), joined);
        next.push(joined);
        used.push(joined);
      }
      parts = next;
    }
    const target = fileAt(key);
    await bucket().combine(parts, target);
    await target.setMetadata({ contentType });
    await Promise.all(used.map(p => p.delete({ ignoreNotFound: true })));
  },
  fileSize: async (key) => {
    const file = fileAt(key);
    const [exists] = await file.exists();
    return exists ? Number((await file.getMetadata())[0].size) : null;
  },
  readStream: (key, start, end) => fileAt(key).createReadStream({ start, end }),
  removeFile: (key) => fileAt(key).delete({ ignoreNotFound: true }),
};
