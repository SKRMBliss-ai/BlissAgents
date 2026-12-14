// Keeps the email queue stocked without anyone pressing "approve": finds missing
// emails, drafts missing drafts, then approves the best-fitting ready prospects and
// due follow-ups. Sending limits (per batch, per day, the IST window) still apply,
// and promo emails, which repeat every 15 days, are never approved here.
const PLACEHOLDER = /\[[A-Za-z ]{2,30}\]|\{\{|\}\}|lorem ipsum/i;
// People who have replied, or asked us to stop, are not nudged.
const NO_NUDGE = ['Interested', 'Meeting Booked', 'Client', 'Not Interested'];

const emailOk = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email || '')
  && !/^(no-?reply|donotreply)@/i.test(email) && !/@skrmblissai\.in$/i.test(email);

const draftOk = (subject, body) => (subject || '').trim().length >= 5
  && (body || '').trim().length >= 120 && body.length <= 4000 && !PLACEHOLDER.test(`${subject} ${body}`);

const fitScore = (p) => Number(/fit score: (\d+)\/8/.exec(p.notes || '')?.[1] || 0);

// No website or web app first (a clear need), then the discovery fit score.
// Drafts written with a chosen offer come first; older one-size drafts only fill gaps.
const rank = (p) => (p.offerAngle ? 10 : 0) + (p.webApp === 'no' ? 2 : 0) + (p.website ? 0 : 1) + fitScore(p);

const isInitialReady = (p) => !p.emailApproved && !p.emailSentAt && emailOk(p.email)
  && draftOk(p.draftEmailSubject, p.draftEmailBody)
  && (!p.status || p.status === 'New') && p.webApp !== 'yes' && !p.doNotContact;

// A nudge that is weeks late would read oddly, so older ones are left for you to decide.
const STALE_DAYS = 10;
const daysBefore = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

const isFollowUpDue = (p, today) => p.emailSentAt && !p.followUpApproved && !p.followUpSentAt && emailOk(p.email)
  && draftOk(p.followUpEmailSubject, p.followUpEmailBody) && p.followUpDate && p.followUpDate <= today && p.followUpDate >= daysBefore(today, STALE_DAYS)
  && !NO_NUDGE.includes(p.status) && !p.doNotContact;

// store: loadProspects/updateProspect. scrape(website) -> { email, hasWebApp }.
// enrich(prospect) -> fields to save (a draft), or {}. Both are limited per run.
const stockQueue = async ({ store, settings, scrape, enrich, enrichFollowUp = async () => ({}), enrichPromo = async () => ({}), today, now = () => new Date(), budgetMs = 120000, maxScrapes = 8, maxDrafts = 3 }) => {
  const started = Date.now();
  const report = { scraped: 0, emailsFound: 0, drafted: 0, redrafted: 0, followUpDrafts: 0, approved: 0, followUps: 0 };
  let prospects = await store.loadProspects();

  // 1. Look for emails on websites we have not checked yet.
  const toScrape = prospects.filter(p => p.website && !p.email && !p.emailCheckedAt).slice(0, maxScrapes);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, toScrape.length) }, async () => {
    while (next < toScrape.length && Date.now() - started < budgetMs) {
      const p = toScrape[next++];
      try {
        const { email, hasWebApp } = await scrape(p.website);
        await store.updateProspect(p.id, {
          emailCheckedAt: now().toISOString(),
          ...(email && { email }),
          webApp: hasWebApp ? 'yes' : 'no',
        });
        report.scraped++;
        if (email) report.emailsFound++;
      } catch (error) {
        console.error('[autopilot] email lookup failed:', p.businessName, error.message);
      }
    }
  }));

  // 2. Draft for prospects that have an email but no draft yet (slow, so only a few per run).
  prospects = await store.loadProspects();
  const toDraft = prospects.filter(p => emailOk(p.email) && !p.draftEmailBody && !p.emailSentAt && p.webApp !== 'yes').slice(0, maxDrafts);
  for (const p of toDraft) {
    if (Date.now() - started > budgetMs) break;
    try {
      const fields = await enrich(p);
      if (Object.keys(fields).length) {
        await store.updateProspect(p.id, fields);
        report.drafted++;
      }
    } catch (error) {
      console.error('[autopilot] drafting failed:', p.businessName, error.message);
    }
  }

  // 2a. Rewrite older drafts that were not written around a chosen offer.
  const stale = prospects.filter(p => emailOk(p.email) && p.draftEmailBody && !p.offerAngle && !p.emailApproved && !p.emailSentAt
    && p.webApp !== 'yes' && (!p.status || p.status === 'New')).slice(0, maxDrafts);
  for (const p of stale) {
    if (Date.now() - started > budgetMs) break;
    try {
      const fields = await enrich(p);
      if (Object.keys(fields).length) {
        await store.updateProspect(p.id, fields);
        report.redrafted++;
      }
    } catch (error) {
      console.error('[autopilot] redrafting failed:', p.businessName, error.message);
    }
  }

  // 2b. A follow-up draft is written when the first email goes out; make up any that failed then.
  const needFollowUp = prospects.filter(p => p.emailSentAt && !p.followUpSentAt && !p.followUpEmailBody && emailOk(p.email)
    && !NO_NUDGE.includes(p.status) && !p.doNotContact && p.emailSentAt >= daysBefore(today, 14)).slice(0, maxDrafts);
  for (const p of needFollowUp) {
    if (Date.now() - started > budgetMs) break;
    try {
      const fields = await enrichFollowUp(p);
      if (Object.keys(fields).length) {
        await store.updateProspect(p.id, fields);
        report.followUpDrafts++;
      }
    } catch (error) {
      console.error('[autopilot] follow-up drafting failed:', p.businessName, error.message);
    }
  }

  // 2c. Rewrite unapproved promo drafts from the older template, keeping their dates.
  const oldPromos = prospects.filter(p => p.promoEmailBody && p.promoVersion !== 2 && !p.promoApproved
    && !p.doNotContact && p.status !== 'Not Interested').slice(0, maxDrafts);
  for (const p of oldPromos) {
    if (Date.now() - started > budgetMs) break;
    const fields = await enrichPromo(p);
    if (Object.keys(fields).length) {
      await store.updateProspect(p.id, { ...fields, promoEligibleDate: p.promoEligibleDate || fields.promoEligibleDate });
    }
  }

  // 3. Approve first emails until the queue holds a few batches, best fit first.
  prospects = await store.loadProspects();
  const target = settings.queueTarget ?? Math.max(6, (settings.emailsPerBatch ?? 2) * 3);
  const waiting = prospects.filter(p => p.emailApproved && !p.emailSentAt && p.email).length;
  const ready = prospects.filter(isInitialReady).sort((a, b) => rank(b) - rank(a));
  for (const p of ready.slice(0, Math.max(0, target - waiting))) {
    await store.updateProspect(p.id, { emailApproved: true, approvedAt: now().toISOString(), autoApproved: true });
    report.approved++;
  }

  // 4. Approve follow-up nudges that have come due.
  for (const p of prospects.filter(p => isFollowUpDue(p, today))) {
    await store.updateProspect(p.id, { followUpApproved: true, followUpApprovedAt: now().toISOString(), autoApproved: true });
    report.followUps++;
  }
  return report;
};

module.exports = { stockQueue, isInitialReady, isFollowUpDue, draftOk, emailOk, rank };
