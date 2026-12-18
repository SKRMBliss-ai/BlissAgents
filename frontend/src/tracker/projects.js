// Helpers for tracker projects. A project can sit inside another (Soulful Mind Studio › Meditation).

// Each project with its full path name, in tree order, so pickers read naturally.
export const projectTree = (projects, { includeArchived = false } = {}) => {
  const shown = projects.filter(p => includeArchived || !p.archived);
  const kids = (parentId) => shown
    .filter(p => (p.parentId || '') === parentId)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
  const out = [];
  const walk = (parentId, trail, depth) => {
    for (const p of kids(parentId)) {
      const path = [...trail, p.name];
      out.push({ ...p, path: path.join(' › '), depth });
      if (depth < 5) walk(p.id, path, depth + 1);
    }
  };
  walk('', [], 0);
  return out;
};

// The project an idea belongs to. Board ideas filed before projects existed fall back to their board.
export const projectOf = (idea, projects) => {
  if (idea.projectId) return projects.find(p => p.id === idea.projectId) || null;
  if (idea.studio) return projects.find(p => p.board === idea.studio) || projects.find(p => !p.parentId && p.name === idea.studio) || null;
  return null;
};

// The project and every project inside it, for filtering.
export const withChildren = (projects, id) => {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of projects) if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) { ids.add(p.id); grew = true; }
  }
  return ids;
};
