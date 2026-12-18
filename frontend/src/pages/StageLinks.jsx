import { LinkRow } from './ProjectLinks';

const LINKS = {
  notebookLink: { label: 'NotebookLM', placeholder: 'https://notebooklm.google.com/notebook/…', home: 'https://notebooklm.google.com/' },
  claudeLink: { label: 'Claude', placeholder: 'https://claude.ai/…', home: 'https://claude.ai/' },
  driveLink: { label: 'Google Drive', placeholder: 'https://docs.google.com/document/d/…', home: 'https://drive.google.com/' },
  chatgptLink: { label: 'ChatGPT', placeholder: 'https://chatgpt.com/c/…', home: 'https://chatgpt.com/' },
  onedriveLink: { label: 'OneDrive', placeholder: 'https://onedrive.live.com/… or a SharePoint share link', home: 'https://onedrive.live.com/' },
};

// The tools each stage of a studio video is worked in.
const STAGE_LINKS = {
  Script: ['notebookLink', 'claudeLink'],
  ScriptReview: ['driveLink', 'chatgptLink'],
  Record: ['onedriveLink'],
};

// This stage's links, ready to fill in, plus the ones saved at other stages.
function StageLinks({ task, onSave }) {
  const current = STAGE_LINKS[task.stage] || [];
  const others = Object.keys(LINKS).filter(key => !current.includes(key) && task[key]);

  return (
    <div className="space-y-2">
      {current.map(key => (
        <div key={key} className="space-y-1">
          <LinkRow label={LINKS[key].label} action="Open" placeholder={LINKS[key].placeholder}
            value={task[key] || ''} onSave={link => onSave({ [key]: link })} />
          {!task[key] && (
            <a className="text-xs underline text-gray-400" href={LINKS[key].home} target="_blank" rel="noreferrer">Go to {LINKS[key].label} ↗</a>
          )}
        </div>
      ))}
      {others.length > 0 && (
        <p className="flex flex-wrap gap-3 text-xs">
          {others.map(key => (
            <a key={key} className="underline text-purple-300" href={task[key]} target="_blank" rel="noreferrer">{LINKS[key].label} ↗</a>
          ))}
        </p>
      )}
    </div>
  );
}

export default StageLinks;
