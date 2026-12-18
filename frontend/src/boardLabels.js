// What a board is called on screen. The key is what the saved videos are filed under,
// so it must not change; only the label does.
const LABELS = { 'Soulful Mind Studio': 'Relationship course' };

export const boardLabel = (name) => LABELS[name] || name;
