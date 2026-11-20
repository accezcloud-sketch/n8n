// Turns the GitHub listing of src/content/blog into ONE item for the writing steps:
// - existingSlugs: every article address that already exists (the new one must differ)
// - isDuplicate / duplicateOf: the topic repeats an existing article or a topic
//   already published from the sheet, so nothing is written and the run moves on.
// - linkTargets / linkListEn / linkListAr: the pages an article may link to (see below).

// ---------- PAGES AN ARTICLE MAY LINK TO ----------
// The ONE list of site pages (without the /en or /ar in front) that articles may
// link to, as in the site's tests/content.test.mjs. Every existing article
// (/blog/<address>) is added automatically from the GitHub listing.
// When the site gets a new page, add it here as one line, for example '/faq',.
// The writing prompts and the Quality Gate both use this list (the Gate reads it
// from this node's output), so this is the only place to change.
const STATIC_LINK_TARGETS = [
  '/services',
  '/services/website-design',
  '/services/search-engine-optimization',
  '/services/content-production',
  '/services/social-media-management',
  '/services/mobile-app-design',
  '/services/brand-identity',
  '/services/ecommerce-design',
  '/services/digital-marketing',
  '/pricing',
  '/contact',
  '/blog',
  '/about',
];

const topicData = $('Find First Pending Topic').first().json;

const files = $input.all()
  .map(item => item.json || {})
  .filter(f => typeof f.name === 'string' && f.name.endsWith('.md'));
// null = the listing failed or came back empty: the duplicate check against
// articles is skipped (the sheet check below still runs, and the Quality Gate
// still refuses an address that exists only if the listing worked).
const existingSlugs = files.length > 0 ? files.map(f => f.name.replace(/\.md$/, '')) : null;

// Topics already published from this sheet (status "used").
let usedTopics = [];
try {
  usedTopics = $('Read Wady Topics').all()
    .map(i => i.json || {})
    .filter(r => String(r[topicData.colB] == null ? '' : r[topicData.colB]).toLowerCase().trim() === 'used')
    .map(r => String(r[topicData.colA] || '').trim())
    .filter(t => t && t !== topicData.topic.trim());
} catch (e) { /* sheet rows unavailable: article check only */ }

// ---------- Words of a title, topic or slug, normalised ----------
// Filler and words almost every post on this site shares are ignored, so two
// posts only match on the words that carry the subject.
const STOP = new Set(('a an and are as at be by can do does for from how in into is it its of on or that the their this to what when where which who why with without your you yours vs versus '
  + 'should need needs between while more less make makes get getting guide tips ways best practices complete ultimate simple step steps '
  + 'smart secret secrets real really right now new top key essential power powerful boost grow growth win winning unlock '
  + 'business businesses company companies brand s saudi arabia ksa gulf gcc riyadh jeddah 2024 2025 2026 2027 '
  + 'cloud valley wady online digital').split(' '));
// Light stemming so "choose" matches "choosing" and "optimization" matches "optimize".
const stem = w => w.replace(/ies$/, 'y')
  .replace(/(?<=\w{3})(?:ization|isation|izing|ising|ized|ised|izes|ises|ize|ise)$/, '')
  .replace(/(?<=\w{3})(?<!s)s$/, '')
  .replace(/(?<=\w{4})ing$/, '')
  .replace(/(?<=\w{4})ation$/, '')
  .replace(/(?<=\w{3})e$/, '');
const words = text => String(text).toLowerCase()
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/['\u2019]/g, '')
  .split(/[^a-z0-9]+/)
  .filter(w => w.length > 2 && !STOP.has(w))
  .map(stem);

const topicWords = new Set(words(topicData.topic));
function overlap(label, text) {
  const own = new Set(words(text));
  const shared = [...own].filter(w => topicWords.has(w)).length;
  const union = new Set([...own, ...topicWords]).size;
  // The existing article is broader and the topic adds subject words of its own
  // ("mobile app design" -> "designing a mobile app onboarding flow", "social media
  // management" -> "... for restaurants"): a narrower new article, not a repeat.
  // One extra word is enough against a short (general) article, two otherwise.
  const narrower = own.size > 0 && shared === own.size && topicWords.size - shared >= (own.size <= 3 ? 1 : 2);
  return { label, shared, narrower, jaccard: union ? shared / union : 0, smaller: Math.min(own.size, topicWords.size) };
}
// Near duplicate (same thresholds as the Accez workflow): 3 or more shared subject
// words with an overlap of 0.6 or more, or every subject word of the shorter one
// shared (3 or more words, or 2 words with an overlap of 0.5 or more), unless the
// topic is a clearly narrower subject than the existing article.
const isNear = o => !o.narrower && ((o.shared >= 3 && (o.jaccard >= 0.6 || o.shared === o.smaller))
  || (o.shared >= 2 && o.shared === o.smaller && o.jaccard >= 0.5));

const candidates = [
  ...(existingSlugs || []).map(s => overlap('article ' + s, s.replace(/-/g, ' '))),
  ...usedTopics.map(t => overlap('sheet topic "' + t.slice(0, 80) + '"', t))
];
const best = topicWords.size === 0 ? null : candidates.filter(isNear)
  .sort((a, b) => b.jaccard - a.jaccard || b.shared - a.shared)[0] || null;

// Link targets: the static pages plus every existing article. If the GitHub
// listing failed, only the static pages (an article address cannot be checked).
const linkTargets = [...new Set([
  ...STATIC_LINK_TARGETS,
  ...(existingSlugs || []).filter(s => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)).map(s => '/blog/' + s)
])];
const linkList = lang => linkTargets.map(t => '/' + lang + t).join('\n');

return [{
  json: {
    topic: topicData.topic,
    existingSlugs,
    linkTargets,
    linkListEn: linkList('en'),
    linkListAr: linkList('ar'),
    isDuplicate: best !== null,
    duplicateOf: best ? best.label : null,
    duplicateReason: best ? best.shared + ' shared words (overlap ' + Math.round(best.jaccard * 100) + '%)' : '',
    retryFeedback: ''
  }
}];
