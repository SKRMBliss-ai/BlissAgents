// Chooses the ONE thing a first email leads with, from what we can genuinely offer this
// business, so the drafts are not all the same pitch. Angles that are already common among
// recent drafts are held back a little so the queue stays varied.
const { hasRealWebsite } = require('./prospectFinder');

const CREATOR_TYPES = ['Meditation & Mindfulness YouTuber', 'Mental Health & Wellness Creator', 'Creator / Influencer Agency', 'Course Affiliate & Community'];
const SERVICE_TYPES = ['hotel', 'homestay', 'restaurant', 'café', 'cafe', 'clinic', 'retailer', 'real estate', 'manufacturer', 'startup', 'salon', 'spa', 'studio'];
const KIDS_WORDS = /\b(school|tuition|kids|children|child|parent|parents|preschool|daycare|montessori|nursery|kindergarten)\b/;

// service: what the draft's "recommended service" becomes. brief: instructions for the writer.
// The branded-app and affiliate angles keep their existing, more detailed blocks in aiHelpers.
const ANGLES = {
  'youtube-explainer': {
    service: 'YouTube explainer video',
    brief: `We now make YouTube explainer videos: we write the script, produce a short video and publish it on YouTube, explaining what a business does, who it is for and how to get in touch. For a business with no website or web app it is a quick way to be findable and easy to share without building a site first. Lead with this single idea, framed around how their customers could understand and find them. Never mention the branded-app idea or the affiliate arrangement.`,
  },
  'website-booking': {
    service: null,
    brief: `Lead with ONE practical digital improvement that suits this kind of business, such as simple online booking or enquiries, a clean easy website, or an AI enquiry assistant for common questions, whichever fits best. Frame it as an opportunity to make things easier for their customers. Never mention the branded-app idea or the affiliate arrangement.`,
  },
  'branded-app': { service: null, brief: null },
  affiliate: { service: null, brief: null },
  'kids-program': {
    service: 'Tiny Kids Transformations for the children and parents they serve',
    brief: `Lead with Tiny Kids Transformations (https://www.skrmblissai.in/tiny-kids-transformations): live 3-day weekend Zoom sessions that help children understand their feelings, emotions and thoughts. Frame it as something that could genuinely help the children or parents they work with, and invite them to take a look. Never mention the branded-app idea or the affiliate arrangement.`,
  },
  'creator-collab': { service: null, brief: null },
};

const hash = (text) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000, 7);

// counts: an object of angle -> how many recent drafts used it; it is updated with the choice.
const chooseAngle = ({ businessName = '', businessType = '', website = '', webApp, notes = '', research = '', gaps = {}, counts = {} }) => {
  if (CREATOR_TYPES.includes(businessType)) return { id: 'creator-collab', ...ANGLES['creator-collab'] };

  const text = `${businessType} ${notes} ${research}`.toLowerCase();
  const realSite = hasRealWebsite(website);
  const scores = {
    'youtube-explainer': !realSite ? 9 : webApp === 'no' ? 5 : webApp === 'yes' ? 1 : 3,
    'website-booking': (SERVICE_TYPES.some(t => text.includes(t)) ? 6 : 3) + (realSite && webApp === 'no' ? 2 : 0) + (!realSite ? 1 : 0) - (webApp === 'yes' ? 3 : 0),
    'branded-app': gaps.mindGymAppPotential >= 3 && gaps.mindGymAppProduct ? gaps.mindGymAppPotential * 2.5 : 0,
    affiliate: gaps.feelingsCourseAffiliateFit >= 3 ? gaps.feelingsCourseAffiliateFit * 2.2 : 0,
    'kids-program': KIDS_WORDS.test(text) ? 8 : 0,
  };

  const total = Math.max(10, Object.values(counts).reduce((a, b) => a + b, 0));
  let best = 'website-booking';
  let bestScore = -Infinity;
  for (const [id, base] of Object.entries(scores)) {
    // Held back by up to 5 points when an angle fills the whole recent queue.
    const score = base - ((counts[id] || 0) / total) * 5 + (hash(`${businessName}${id}`) % 100) / 1000;
    if (score > bestScore) { best = id; bestScore = score; }
  }
  counts[best] = (counts[best] || 0) + 1;
  return { id: best, ...ANGLES[best] };
};

module.exports = { chooseAngle, ANGLES };
