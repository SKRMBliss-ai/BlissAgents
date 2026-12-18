import { projectTree } from './projects';

const field = 'rounded-lg bg-gray-950 border border-gray-700 px-2.5 py-1.5 text-sm text-white focus:outline-none focus:border-purple-400';

function ProjectSelect({ projects, value, onChange, emptyLabel = 'No project', label = 'Project', className = '' }) {
  const tree = projectTree(projects);
  // Keep an archived project visible when it is the current choice.
  const current = value && !tree.some(p => p.id === value) && projects.find(p => p.id === value);
  return (
    <select aria-label={label} className={`${field} ${className}`} value={value || ''} onChange={e => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {current && <option value={current.id}>{current.name} (archived)</option>}
      {tree.map(p => (
        <option key={p.id} value={p.id}>{'\u00A0\u00A0'.repeat(p.depth)}{p.depth ? '› ' : ''}{p.name}</option>
      ))}
    </select>
  );
}

export function ProjectChip({ project }) {
  if (!project) return null;
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-gray-700 px-2 text-xs text-gray-300">
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: project.colour || '#a855f7' }} />
      <span className="truncate">{project.name}</span>
    </span>
  );
}

export default ProjectSelect;
