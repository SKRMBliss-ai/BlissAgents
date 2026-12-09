// Script engine: turns a book, a course outline or notes into a calm, emotionally powerful
// spoken script, one section at a time so that each step stays within the time limit of
// a web request. Every function takes `complete({ system, user, temperature, maxTokens })`
// and returns the model's text, so it can be tested without calling an AI service.

const WORDS_PER_MINUTE = 140;
const MIN_MINUTES = 10;
const MAX_MINUTES = 20;

// What the best scripts have in common, written as instructions for the writer.
const STYLE_GUIDE = `
You write spoken scripts for calm, emotionally powerful teaching videos. The listener is one person, alone, who needs to feel understood. These are the habits of the style:

VOICE
- Warm, wise and unhurried, like a trusted friend sitting beside the listener. Speak to "you". Use "we" when sharing a struggle everyone has.
- Never preachy, never dramatic, never hype. Gentle humour is welcome ("It's almost funny, isn't it?").
- Plain, everyday words. No jargon, no Sanskrit or technical terms unless explained in one line.

SHAPE AND RHYTHM
- Short paragraphs. Many are a single sentence. A one-line paragraph is a pause for the listener to breathe.
- Questions the listener answers silently: "When was the last time...?" "What if...?" "Is that really living, or a slow disappearing?"
- Contrast and gentle paradox: not X, but Y. "By being less available to the noise, you become more available to your life."
- Repetition on purpose: one phrase returns at the end of sections, and the final lines echo the opening.
- Move from the listener's own everyday moments, to the deeper idea, to the relief of seeing it differently.

IMAGES
- One fresh, concrete image per idea, taken from ordinary life (a borrowed coat, a river, a courtroom in the head, a child building a sandcastle). Explain the idea through the image, then return to the listener's life.
- Never reuse an image that appears in the source material.

EMOTION
- Name the fear honestly ("These are not silly questions."). Say when something is hard ("I won't pretend this is easy.").
- Include the caution that stops a misreading ("Please don't misunderstand...").
- Be gentle on setbacks: practising, not failing.
- End hope with something small and doable, never a promise of a cure. Never claim to heal, cure or transform lives. When a topic touches children's or mental health, include a short, kind line to seek a qualified professional if the difficulty continues.

ORIGINALITY
- The source is only material to understand. Explain its ideas in completely new words and new examples. Never copy or closely follow sentences from it. At most one short quotation (under 15 words) with its author named.
`;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const wordCount = (text) => (String(text).match(/\S+/g) || []).length;

const parseJson = (text) => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The writer did not return a plan. Please try again.');
  return JSON.parse(text.slice(start, end + 1));
};

// Splits long material into pieces of about `size` characters, on paragraph breaks.
const chunkText = (text, size = 12000) => {
  const chunks = [];
  let current = '';
  for (const paragraph of String(text).split(/\n{2,}/)) {
    if (current && current.length + paragraph.length > size) { chunks.push(current); current = ''; }
    current += (current ? '\n\n' : '') + paragraph;
    while (current.length > size * 1.5) { chunks.push(current.slice(0, size)); current = current.slice(size); }
  }
  if (current.trim()) chunks.push(current);
  return chunks;
};

// Reads one piece of the source and keeps what a script could use.
const condense = (complete, { chunk, brief }) => complete({
  system: 'You read teaching material carefully and take faithful notes. Plain text only.',
  user: `${brief ? `The script will focus on: ${brief}\n\n` : ''}Read this part of the source and write notes of at most 350 words:
- the main teachings and arguments, in your own words (no copied sentences)
- any story, example or practice it uses, in one line each
- the emotional heart of it: what the reader is struggling with, and what shifts for them

SOURCE:
${chunk}`,
  temperature: 0.3,
  maxTokens: 700,
});

// Plans the whole script: title, emotional arc and sections with a share of the length.
const makeOutline = async (complete, { notes, brief, minutes, title, voice }) => {
  const total = clamp(Math.round(minutes), MIN_MINUTES, MAX_MINUTES) * WORDS_PER_MINUTE;
  const sections = minutes <= 13 ? '5 or 6' : minutes <= 17 ? '6 or 7' : '7 or 8';
  const raw = await complete({
    system: `${STYLE_GUIDE}\nYou plan scripts. Return only valid JSON.`,
    user: `Plan a spoken script of about ${total} words (${minutes} minutes) for a ${voice || 'male'} narrator.
${title ? `Working title: ${title}\n` : ''}${brief ? `Focus requested: ${brief}\n` : ''}
Material to draw on (notes):
${notes}

Return JSON:
{
 "title": "a strong, emotional title (max 8 words)",
 "subtitle": "one line promise",
 "altTitles": ["three other title options"],
 "coreIdea": "the one idea the whole script serves, in one sentence",
 "arc": "how the listener's feeling moves, from start to end, in one or two sentences",
 "refrain": "a short phrase that returns at the end of sections",
 "closingLine": "the final line, echoing the opening",
 "sections": [ { "name": "short name", "purpose": "what this section does for the listener", "ideas": ["2 to 4 ideas, in your own words"], "image": "one fresh everyday image not used in the source", "share": 0.15 } ]
}
Use ${sections} sections. The first is a hook that begins with a question or a moment from the listener's day. The last is a short practice for the listener and the closing line. Shares must add up to 1.`,
    temperature: 0.7,
    maxTokens: 1800,
  });
  const outline = parseJson(raw);
  if (!Array.isArray(outline.sections) || outline.sections.length < 3) throw new Error('The plan had too few sections. Please try again.');
  const shareSum = outline.sections.reduce((sum, s) => sum + (Number(s.share) || 0), 0) || 1;
  outline.sections = outline.sections.map(s => ({ ...s, words: Math.round(((Number(s.share) || 1 / outline.sections.length) / shareSum) * total) }));
  outline.totalWords = total;
  return outline;
};

// Writes one section. `previous` is the end of what has been written so far.
const writeSection = async (complete, { outline, index, previous, voice }) => {
  const section = outline.sections[index];
  const last = index === outline.sections.length - 1;
  const text = await complete({
    system: STYLE_GUIDE,
    user: `You are writing section ${index + 1} of ${outline.sections.length} of a spoken script titled "${outline.title}".

THE WHOLE SCRIPT
Core idea: ${outline.coreIdea}
Emotional arc: ${outline.arc}
Refrain that returns: ${outline.refrain}
All sections: ${outline.sections.map((s, i) => `${i + 1}. ${s.name}`).join(' | ')}

THIS SECTION: "${section.name}"
Purpose: ${section.purpose}
Ideas to cover (in new words): ${(section.ideas || []).join('; ')}
Image to build it around: ${section.image || 'one fresh everyday image'}
Length: about ${section.words} words.
${previous ? `\nThe script so far ends with:\n"""${previous}"""\nContinue naturally from there. Do not repeat what was said.` : '\nThis is the opening: start with a question or a small, familiar moment from the listener\'s day. No greeting and no introduction.'}
${last ? `\nThis is the final section. Include a short practice of two or three gentle steps (breath, a hand on the heart, one or two questions) and end exactly on this closing line: "${outline.closingLine}"` : '\nEnd the section on a line that leads the listener into the next idea. Do not conclude the whole script.'}

Write only the narration, in short paragraphs with blank lines between them. No headings, no stage directions, no lists, no markdown, no quotation of the instructions.`,
    temperature: 0.85,
    maxTokens: Math.round(section.words * 2) + 300,
  });
  return text.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\n{3,}/g, '\n\n');
};

const VOICE_LINES = {
  male: 'Calm, warm, thoughtful male narration. Speak naturally, like a wise friend sitting beside the listener. A slightly slow pace. Pause briefly after reflective lines and longer between sections. Sound relaxed and reassuring, never dramatic, never whispering. Let the important sentences breathe.',
  female: 'Calm, warm, thoughtful female narration. Speak naturally, like a wise friend sitting beside the listener. A slightly slow pace. Pause briefly after reflective lines and longer between sections. Sound relaxed and reassuring, never dramatic, never whispering. Let the important sentences breathe.',
};

// Joins the written sections into one document.
const assemble = ({ outline, sections, voice }) => {
  const body = sections.join('\n\n---\n\n');
  const words = wordCount(body);
  return {
    title: outline.title,
    subtitle: outline.subtitle || '',
    altTitles: outline.altTitles || [],
    words,
    minutes: Math.round((words / WORDS_PER_MINUTE) * 10) / 10,
    text: `[VOICE INSTRUCTIONS: ${VOICE_LINES[voice] || VOICE_LINES.male}]\n\n${body}\n`,
  };
};

module.exports = { STYLE_GUIDE, WORDS_PER_MINUTE, MIN_MINUTES, MAX_MINUTES, chunkText, condense, makeOutline, writeSection, assemble, wordCount };
