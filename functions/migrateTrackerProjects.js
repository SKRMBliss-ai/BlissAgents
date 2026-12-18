// Files existing board ideas under their matching project. Additive and safe to re-run:
// it creates any missing projects, then adds `projectId` to ideas that have none.
// It never deletes or changes any other field.
//
// Dry run (default, changes nothing):  node migrateTrackerProjects.js
// Apply:                               node migrateTrackerProjects.js --apply
const { buildSeed } = require('./trackerProjects');

const BOARD_NAMES = ['Soulful Mind Studio', 'Soulful Breath Studio', 'Wisdom Untethered Course', "Rashmi's Work"];
const PALETTE = ['#a855f7', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#6366f1'];
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

const migrate = async (store, { apply = false, log = console.log } = {}) => {
  const projects = await store.listProjects();
  const report = { createdProjects: [], linkedBoards: [], filedIdeas: 0, skippedIdeas: 0, untouchedIdeas: 0 };

  for (const item of buildSeed(BOARD_NAMES)) {
    const parent = item.parent
      ? projects.find(p => p.board === item.parent) || projects.find(p => !p.parentId && same(p.name, item.parent)) : null;
    if (item.parent && !parent) continue;
    // A board whose project was renamed already has one.
    if (!item.parent && projects.some(p => p.board === item.name)) continue;
    const parentId = parent?.id || '';
    if (projects.some(p => (p.parentId || '') === parentId && same(p.name, item.name))) continue;
    report.createdProjects.push(item.parent ? `${item.parent} > ${item.name}` : item.name);
    const project = {
      name: item.name, parentId, ...(!item.parent && BOARD_NAMES.includes(item.name) && { board: item.name }), colour: PALETTE[projects.length % PALETTE.length], icon: '', description: '',
      order: projects.filter(p => (p.parentId || '') === parentId).length,
      archived: false, createdAt: new Date().toISOString(),
    };
    // A dry run keeps a stand-in in memory only, so the report counts what would happen.
    projects.push(apply ? await store.createProject(project) : { id: `(new) ${item.name}`, ...project });
  }

  // A board's project remembers which board it is, so renaming the project keeps its videos and course.
  for (const name of BOARD_NAMES) {
    if (projects.some(p => p.board === name)) continue;
    const project = projects.find(p => !p.parentId && !p.board && same(p.name, name));
    if (!project) continue;
    report.linkedBoards.push(name);
    project.board = name;
    if (apply) await store.mutateProject(project.id, (p) => (p.board ? p : { ...p, board: name }));
  }

  for (const idea of await store.list()) {
    if (idea.projectId) { report.skippedIdeas++; continue; }
    const project = idea.studio && (projects.find(p => p.board === idea.studio) || projects.find(p => !p.parentId && same(p.name, idea.studio)));
    if (!project) { report.untouchedIdeas++; continue; }
    report.filedIdeas++;
    if (apply) await store.mutate(idea.id, (i) => (i.projectId ? i : { ...i, projectId: project.id }));
  }

  log(`${apply ? 'APPLIED' : 'DRY RUN (nothing changed)'}`);
  log(`Projects to create: ${report.createdProjects.length ? report.createdProjects.join(', ') : 'none'}`);
  log(`Boards linked to their project: ${report.linkedBoards.length ? report.linkedBoards.join(', ') : 'none'}`);
  log(`Ideas filed under a project: ${report.filedIdeas}`);
  log(`Ideas already filed (left alone): ${report.skippedIdeas}`);
  log(`Ideas with no board, left as they are (Daily list, Ideas bucket): ${report.untouchedIdeas}`);
  return report;
};

if (require.main === module) {
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp();
  migrate(require('./trackerStore'), { apply: process.argv.includes('--apply') })
    .catch((e) => { console.error(e); process.exitCode = 1; });
}

module.exports = { migrate, BOARD_NAMES };
