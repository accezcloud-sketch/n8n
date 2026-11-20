// Collects the two Gemini answers into structured data for the Quality Gate:
// `frontmatter` (one object, English + Arabic fields), the two bodies, and the
// article address (slug). The file itself is written by "Quality Gate", so all
// fixes and checks happen in one place before anything is pushed.
const d = $input.first().json;
const plan = $('Collect Existing Posts').first().json;
const existingSlugs = plan.existingSlugs || [];

// The AI-chosen service -> its number + bilingual kicker (matches existing posts)
const SERVICES = {
  'website-design':             { num: 1, kicker: 'Design',            kickerAr: 'تصميم' },
  'search-engine-optimization': { num: 2, kicker: 'SEO',               kickerAr: 'سيو' },
  'content-production':         { num: 3, kicker: 'Content',           kickerAr: 'محتوى' },
  'social-media-management':    { num: 4, kicker: 'Social media',      kickerAr: 'سوشيال ميديا' },
  'mobile-app-design':          { num: 5, kicker: 'Mobile apps',       kickerAr: 'تطبيقات' },
  'brand-identity':             { num: 6, kicker: 'Brand identity',    kickerAr: 'هوية تجارية' },
  'ecommerce-design':           { num: 7, kicker: 'E-commerce',        kickerAr: 'تجارة إلكترونية' },
  'digital-marketing':          { num: 8, kicker: 'Digital marketing', kickerAr: 'تسويق إلكتروني' },
};
const svc = SERVICES[d.service] || SERVICES['content-production'];

// Dates. The site shows dates from isoDate (Saudi month names in Arabic); date and
// dateAr are only a fallback, written with the same Saudi month names.
const now = $now;
const iso = now.toFormat('yyyy-MM-dd');
const enMonths = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const arMonths = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const y = Number(iso.slice(0, 4)), mo = Number(iso.slice(5, 7)), day = Number(iso.slice(8, 10));
const toAr = (n) => String(n).replace(/[0-9]/g, (ch) => '٠١٢٣٤٥٦٧٨٩'[ch]);
const num = String(svc.num).padStart(2, '0');

// Reading time (the site works it out again from the words shown; kept for old readers of the file).
const words = s => (String(s || '').match(/\S+/g) || []).length;
const enMin = Math.max(1, Math.ceil(words(d.enBody) / 200));
const arMin = Math.max(1, Math.ceil(words(d.arBody) / 200));
const arRead = arMin === 1 ? 'دقيقة واحدة' : arMin === 2 ? 'دقيقتان' : toAr(arMin) + (arMin <= 10 ? ' دقائق' : ' دقيقة');

const frontmatter = {
  title: d.enTitle || '',
  titleAr: d.arTitle || '',
  excerpt: d.enExcerpt || '',
  excerptAr: d.arExcerpt || '',
  description: d.enDescription || '',
  descriptionAr: d.arDescription || '',
  num,
  numAr: toAr(num),
  kicker: svc.kicker,
  kickerAr: svc.kickerAr,
  date: enMonths[mo - 1] + ' ' + day + ', ' + y,
  dateAr: toAr(day) + ' ' + arMonths[mo - 1] + ' ' + toAr(y),
  isoDate: iso,
  readTime: enMin + ' min',
  readTimeAr: arRead,
  serviceNum: num,
};

// Article address: lower case words joined by hyphens, at most 60 characters,
// cut on a whole word, never ending on a small word ("...-for-the"), and
// apostrophes dropped ("brand's" -> "brands", not "brand-s").
function slugify(text, max = 60) {
  const full = String(text || '').toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  let cut = full;
  if (full.length > max) {
    const head = full.slice(0, max + 1);
    const lastHyphen = head.lastIndexOf('-');
    cut = lastHyphen > 0 ? head.slice(0, lastHyphen) : full.slice(0, max);
  }
  const DANGLING = new Set('a an and as at by for from in into of on or the to with you your vs that this while beyond'.split(' '));
  const parts = cut.replace(/-+$/, '').split('-').filter(Boolean);
  while (parts.length > 3 && DANGLING.has(parts[parts.length - 1])) parts.pop();
  return parts.join('-');
}
// From the English title; if that address is taken, from the sheet topic.
// If both are taken, the Quality Gate fails the post and the rewrite gets a new title.
const fromTitle = slugify(d.enTitle);
const fromTopic = slugify(d.topic);
let slug = fromTitle || fromTopic;
if (existingSlugs.includes(slug) && fromTopic && !existingSlugs.includes(fromTopic)) slug = fromTopic;

return [{ json: {
  topic: d.topic,
  rowNumber: d.rowNumber,
  colA: d.colA,
  colB: d.colB,
  colC: d.colC,
  todayDate: iso,
  service: d.service,
  num,
  slug,
  frontmatter,
  enBody: d.enBody || '',
  arBody: d.arBody || '',
} }];
