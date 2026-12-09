// Script engine: turns a book, a course outline or notes about any self-help or spiritual
// topic into a spoken script, one section at a time so each step stays within the time limit
// of a web request. Every function takes `complete({ system, user, temperature, maxTokens })`
// and returns the model's text, so it can be tested without calling an AI service.

const WORDS_PER_MINUTE = 140;
const MIN_MINUTES = 10;
const MAX_MINUTES = 20;

// Principles, not a template: the topic decides the shape, the tone and the examples.
const STYLE_GUIDE = `
You write spoken scripts for videos about self-help, spiritual and personal-growth topics. A script works when a real person thinks "someone finally said it plainly", not when it sounds poetic.

START WITH THE TOPIC AND THE PERSON
- Work out who is listening and what they are going through right now. Assume a complete beginner who has never read anything on this subject.
- Let the topic decide everything else: how it opens, how it moves, the tone, the examples. A practical habit, a grief, a mantra, a lesson on letting go and a story each need a different script. Do not use a stock format, and do not copy the shape of any sample you have seen.

SIMPLE FIRST
- Use everyday words a 12-year-old knows. Short, clear sentences. One idea at a time.
- If a special term is unavoidable (ego, karma, surrender, witness, samskara), explain it in one plain sentence the first time, with something from ordinary life.
- Give every idea a small, real, concrete example: what it looks like on an ordinary Tuesday.
- Never pile up abstract words ("consciousness", "essence", "your authentic self") without saying what they look like in real life.
- Someone half-listening while washing up should still follow every sentence.
- Beautiful, poetic lines are welcome when they carry the idea. But every poetic thought must be followed straight away by a plain explanation or a relatable example, so the listener thinks "this is exactly what happens in my life" and not "that sounds lovely, but what does it mean?".

POWER COMES FROM TRUTH AND DETAIL
- Say the thing people feel but rarely say out loud. Name the real moments: rereading a message, the smile put on for others, the thought that arrives at 2 a.m.
- Specific beats general. "You check your phone before you check how you feel" says more than "we are disconnected from ourselves".
- Be honest about what is hard and what nobody can promise. Never promise a cure, a transformation or healing. If the topic touches serious distress, include one kind sentence about speaking to a qualified professional.
- Let emotion come from being precise. Do not announce it ("this is deeply powerful") and do not use big words to sound deep.

STORIES
- People remember stories. Where a story would make an idea land, tell one: an ordinary person in a specific everyday situation, a small turning point, then a plain link back to the idea. A few lines to a short paragraph is enough.
- Introduce them as examples, not as fact: "Picture a woman called Meera...", "Think of a man who...", "Maybe you know someone like this." Never present one as a true event, a client, or the narrator's own experience.
- Use them only where they help. Do not force a story into every section. At most one per section, and some sections need none. A forced story is worse than no story.
- Keep people and places ordinary and believable. Vary names and settings so they suit the listener.

SOUND LIKE A PERSON, NOT AN AI
- Write the way a thoughtful person really talks to one friend: contractions, plain phrasing, an occasional light touch of humour.
- Vary the rhythm naturally. Some sentences are long and winding, some are four words. Do not make every paragraph one line, and do not repeat the same pattern in every section.
- Do not invent stories about the narrator, and do not invent facts, studies, statistics or quotes. Use everyday scenes introduced as "picture someone who..." or "maybe you've been there".
- Avoid the usual machine habits: "Let's dive in", "In a world where", "In today's fast-paced world", "It's not X, it's Y" used again and again, groups of three used as a reflex, "journey", "tapestry", "unlock", "embrace", "navigate", "delve", "profound", "you are enough" as a slogan, "Imagine..." as an opener more than once, a question at the end of every section, and a neat moral at the end of every section. Do not use em dashes.
- Not every section needs to end on a quotable line. Sometimes just stop when the thought is done.

SPOKEN, NOT WRITTEN
- This will be read aloud by a voice. No headings, lists, brackets, emojis or stage directions. Write numbers the way they are spoken.

ORIGINALITY
- The source is only material to understand. Explain its ideas in completely new words and with new examples. Never copy or closely follow its sentences. At most one short quotation (under 15 words) with its author named.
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
- what the reader is struggling with, and what shifts for them

SOURCE:
${chunk}`,
  temperature: 0.3,
  maxTokens: 700,
});

// Plans the whole script around this topic: who it is for, the one simple idea, the shape,
// the tone and the sections, with a share of the length each.
const makeOutline = async (complete, { notes, brief, minutes, title, voice }) => {
  const total = clamp(Math.round(minutes), MIN_MINUTES, MAX_MINUTES) * WORDS_PER_MINUTE;
  const sections = minutes <= 13 ? '5 or 6' : minutes <= 17 ? '6 or 7' : '7 or 8';
  const raw = await complete({
    system: `${STYLE_GUIDE}\nYou plan scripts. Return only valid JSON.`,
    user: `Plan a spoken script of about ${total} words (${minutes} minutes) for a ${voice || 'male'} narrator.
${title ? `Working title: ${title}\n` : ''}${brief ? `Focus requested: ${brief}\n` : ''}
Material to draw on (notes):
${notes}

Think about this topic first. Who is the beginner listening, and what are they feeling right now? What is the one simple idea they should leave with? What shape and tone would suit THIS topic best?

Return JSON:
{
 "title": "a clear, human title (max 8 words) that a person would actually click",
 "subtitle": "one plain line promise",
 "altTitles": ["three other title options"],
 "topicType": "what kind of topic this is, in a few words",
 "listener": "who is listening and what they feel right now, in one or two sentences",
 "bigIdea": "the one simple idea, in words a child could repeat, in one sentence",
 "shape": "how this script moves, chosen for this topic, in one or two sentences",
 "tone": "the tone that suits this topic, in a few plain words",
 "voiceDirection": "one or two sentences of direction for the narrator: pace, warmth, pauses, fitting this topic",
 "ending": "what the listener should be left feeling or able to do at the end",
 "sections": [ { "name": "short name", "purpose": "what this section does for the listener", "ideas": ["2 to 4 ideas, in your own words"], "example": "one concrete everyday scene or comparison, in simple terms", "story": "a short story idea (who, what happens, the small turning point) if a story would help this section, otherwise an empty string", "share": 0.15 } ]
}
Use ${sections} sections, or fewer or more if the topic needs it. Open in whatever way suits the topic. Shares must add up to 1.`,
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
const writeSection = async (complete, { outline, index, previous }) => {
  const section = outline.sections[index];
  const last = index === outline.sections.length - 1;
  const text = await complete({
    system: STYLE_GUIDE,
    user: `You are writing section ${index + 1} of ${outline.sections.length} of a spoken script titled "${outline.title}".

THE WHOLE SCRIPT
Topic: ${outline.topicType || 'self-help'}
Listener: ${outline.listener || 'a beginner'}
The one simple idea: ${outline.bigIdea || outline.coreIdea || ''}
Shape: ${outline.shape || ''}
Tone: ${outline.tone || 'warm and plain'}
All sections: ${outline.sections.map((s, i) => `${i + 1}. ${s.name}`).join(' | ')}

THIS SECTION: "${section.name}"
Purpose: ${section.purpose}
Ideas to cover (in new words): ${(section.ideas || []).join('; ')}
Example to build it around: ${section.example || section.image || 'one concrete everyday scene'}
${section.story ? `Story to tell here, briefly and simply, introduced as an example (not as a true event): ${section.story}` : 'No story needed in this section.'}
If you use a poetic line, follow it at once with a plain explanation or a relatable example.
Length: about ${section.words} words.
${previous ? `\nThe script so far ends with:\n"""${previous}"""\nContinue naturally from there. Do not repeat what was said, and do not use the same pattern as the part before.` : `\nThis is the opening. Begin the way the shape describes, in a way that suits this topic. No greeting and no introduction of yourself or the video.`}
${last ? `\nThis is the final section. End the way this describes: ${outline.ending || 'with something the listener can do or feel'}. Do not add a generic moral or slogan at the end.` : '\nEnd the section where the thought is complete, so the next section can follow. Do not conclude the whole script.'}

Write only the narration, in paragraphs with blank lines between them. No headings, no stage directions, no lists, no markdown. Keep every sentence easy to follow for a beginner.`,
    temperature: 0.8,
    maxTokens: Math.round(section.words * 2) + 300,
  });
  return text.replace(/^["'\s]+|["'\s]+$/g, '').replace(/—/g, ',').replace(/\n{3,}/g, '\n\n');
};

// Joins the written sections into one document, with direction for the voice.
const assemble = ({ outline, sections, voice }) => {
  const body = sections.join('\n\n---\n\n');
  const words = wordCount(body);
  const narrator = voice === 'female' ? 'Female' : 'Male';
  const direction = outline.voiceDirection || 'Warm and natural, at an unhurried pace, with short pauses after important thoughts.';
  return {
    title: outline.title,
    subtitle: outline.subtitle || '',
    altTitles: outline.altTitles || [],
    words,
    minutes: Math.round((words / WORDS_PER_MINUTE) * 10) / 10,
    text: `[VOICE INSTRUCTIONS: ${narrator} narrator. ${direction}]\n\n${body}\n`,
  };
};

module.exports = { STYLE_GUIDE, WORDS_PER_MINUTE, MIN_MINUTES, MAX_MINUTES, chunkText, condense, makeOutline, writeSection, assemble, wordCount };
