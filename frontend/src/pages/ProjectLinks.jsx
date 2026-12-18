import React, { useState } from 'react';

const field = 'rounded-lg bg-gray-950 border border-gray-700 px-2.5 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-400';
const button = 'rounded-lg bg-purple-500 hover:bg-purple-600 px-3 py-1.5 text-sm font-semibold';

// The address to show inside the page, built only from a recognised Google file or folder id.
export const driveEmbed = (link) => {
  let url;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (url.hostname === 'docs.google.com') {
    const doc = /^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(url.pathname);
    return doc ? `https://docs.google.com/${doc[1]}/d/${doc[2]}/edit` : null;
  }
  if (url.hostname === 'drive.google.com') {
    const file = /^\/file\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(url.pathname);
    if (file) return `https://drive.google.com/file/d/${file[1]}/preview`;
    const folder = /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/.exec(url.pathname);
    return folder ? `https://drive.google.com/embeddedfolderview?id=${folder[1]}#list` : null;
  }
  return null;
};

export function LinkRow({ label, action, placeholder, value, onSave }) {
  // null means "show what is saved", so background refreshes never overwrite typing.
  const [draft, setDraft] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (await onSave(draft.trim())) setDraft(null);
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <span className="w-32 text-sm text-gray-300">{label}</span>
      <input aria-label={label} type="url" className={`${field} flex-1 min-w-48`} placeholder={placeholder}
        value={draft ?? value} onChange={e => setDraft(e.target.value)} />
      {draft !== null && draft !== value && <button className={button}>Save</button>}
      {value
        ? <a className={`${field} font-semibold text-purple-300`} href={value} target="_blank" rel="noreferrer">{action} ↗</a>
        : <span className="text-xs font-semibold text-amber-300">Missing</span>}
    </form>
  );
}

function ProjectLinks({ task, onSave }) {
  return (
    <div className="space-y-2">
      <LinkRow label="Claude project" action="Open" placeholder="https://claude.ai/project/… where the script starts"
        value={task.claudeLink || ''} onSave={claudeLink => onSave({ claudeLink })} />
      <LinkRow label="Google Drive" action="Open" placeholder="https://docs.google.com/document/d/… where the script is kept"
        value={task.driveLink || ''} onSave={driveLink => onSave({ driveLink })} />
    </div>
  );
}

export default ProjectLinks;
