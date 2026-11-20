// QUALITY GATE: fixes what code can fix safely, writes the final markdown file,
// then checks it against the website's rules before anything is pushed.
// Every failed check is listed in `qualityIssues`. If there is any, nothing is
// pushed: "Decide Retry" has Gemini rewrite the post with these problems
// (3 attempts in total), then marks the topic "skipped" and moves on to the
// next pending topic. Nobody has to approve anything.
//
// The site rules come from the cloudvalley repo: src/lib/blog-data.ts (the
// renderer supports only "## " headings, "- " bullets, "> " quotes and plain
// paragraphs; "> question" followed by plain answer lines is a FAQ item),
// tests/content.test.mjs, SEO-GEO.md and the owner's decisions (no long dashes,
// Saudi month names, descriptions of 160 characters or fewer, no unsourced
// statistics, one FAQ heading per language).
//
// Internal links: up to LINKS_MAX well-formed [text](/en/...) or [text](/ar/...)
// links per language are kept when they point to a page in the list of link
// targets. That list is ONE array, STATIC_LINK_TARGETS, at the top of the
// "Collect Existing Posts" node (plus every existing article from the GitHub
// listing); this node reads it from there, so a new site page is added there only.
// Every other link becomes plain text: external, unknown page, other language,
// the article itself, in a heading, FAQ question or summary block, broken, or
// beyond the limit. Images are always removed.
//
// The limits below are the only knobs.
const DESCRIPTION_MAX = 160;   // tests/content.test.mjs (counted in characters, not bytes)
const DESCRIPTION_MIN = 70;
const TITLE_MAX = 100;
const MIN_WORDS_EN = 500;      // the brief asks for 700 to 950
const MIN_WORDS_AR = 400;
const SUMMARY_MIN_WORDS = 25;  // the brief asks for 60 to 90
const FAQ_KEEP = 3;            // the brief asks for exactly 3; extra questions are dropped
const FAQ_MIN = 2;             // fewer than this fails the post
const REMOVE_PRICE_FIGURES = false; // true: also remove sentences with SAR amounts
const LINKS_MAX = 3;           // internal links kept per language; the brief asks for 2 to 3

const data = $input.first().json;
const plan = $('Collect Existing Posts').first().json;
const existingSlugs = plan.existingSlugs; // null if the GitHub listing failed
// Pages a link may point to, without /en or /ar (see "Collect Existing Posts").
const LINK_TARGETS = Array.isArray(plan.linkTargets) ? plan.linkTargets : [];
const slug = String(data.slug || '');
const fm = { ...(data.frontmatter || {}) };
const issues = [];
const fail = msg => { if (!issues.includes(msg)) issues.push(msg); };
const autoFixes = [];
const fixed = label => { if (!autoFixes.includes(label)) autoFixes.push(label); };

const FAQ_EN = '## Frequently Asked Questions';
const FAQ_AR = '## الأسئلة الشائعة';
const AR_LETTER = /[\u0600-\u06FF]/;
const arCount = s => (String(s).match(/[\u0600-\u06FF]/g) || []).length;
const latinCount = s => (String(s).match(/[A-Za-z]/g) || []).length;
const chars = s => [...String(s || '')].length;
const words = s => (String(s || '').match(/\S+/g) || []).length;
const sentencesOf = s => String(s).split(/(?<=[.!?؟])\s+/);
const SMALL_END = /\s+(?:a|an|and|as|at|by|for|from|in|into|of|on|or|the|to|with|vs|your|their|this|that|و|في|من|على|إلى|عن|مع|هذا|هذه|التي|الذي|ذلك)$/i;
const cutWords = (s, max) => {
  const str = String(s);
  let out = [...str].slice(0, max + 1).join('');
  const sp = out.lastIndexOf(' ');
  out = sp > 0 ? out.slice(0, sp) : [...str].slice(0, max).join('');
  for (let i = 0; i < 3; i++) out = out.replace(/[\s,،:;؛.\-]+$/, '').replace(SMALL_END, '');
  return out.trim();
};

// ---------- Patterns shared by the fixes and the checks ----------
// Links, exactly as the site reads them (src/lib/article-markdown.ts).
const LINK_RE = /\[([^[\]\n]+)\]\(([^()\s]+)\)/g;
const INTERNAL_HREF = /^\/(ar|en)(\/[a-z0-9-]+)*$/;
const unlink = s => String(s).replace(LINK_RE, (m, anchor) => anchor.trim());
const STUDY = /\b(?:a|one|another|recent|new)\s+(?:recent\s+|new\s+)?(?:study|survey|report)\b|\bstudies\s+(?:show|suggest|find|found|indicate)|\bresearch\s+(?:shows|suggests|finds|found|indicates)\b|\baccording\s+to\s+(?:a|recent|industry|the\s+latest)\s+(?:study|survey|research|report|data)|\bdata\s+(?:shows|suggests)\b|\bstatistics\s+show\b|(?:أظهرت|تشير|وجدت|كشفت|تؤكد)\s+(?:دراسة|الدراسات|دراسات|الأبحاث|أبحاث|استطلاع|الإحصاءات|إحصاءات|البيانات)|وفق(?:ًا|ا)\s+ل(?:دراسة|استطلاع|بحث|تقرير|إحصاءات)|دراسة\s+حديثة|استطلاع\s+حديث/i;
// The official Saudi VAT rate (15%) is a fact, not a statistic.
const OFFICIAL_RATE = /(?:15|١٥)\s?(?:%|٪)[^.\n]{0,40}(?:VAT|value[\s-]added\s+tax|ضريبة\s+القيمة\s+المضافة)|(?:VAT|value[\s-]added\s+tax|ضريبة\s+القيمة\s+المضافة)[^.\n]{0,60}(?:15|١٥)\s?(?:%|٪)/gi;
const PERCENT = /[\d٠-٩]\s?(?:%|٪)|(?:%|٪)\s?[\d٠-٩]|\bper\s?cent\b|\bpercent\b|بالمائة|بالمئة|في المائة|في المئة/i;
const MULTIPLIER = /\b\d+(?:\.\d+)?x\s+(?:more|higher|faster|better|the)\b|\b\d+\s+times\s+(?:more|higher|faster|better|as\s+likely|likelier)\b|\b(?:\d+|one|two|three|four|five|six|seven|eight|nine)\s+(?:out\s+of|in)\s+(?:every\s+)?(?:\d+|ten|five|four|three)\b(?!\s+(?:days?|weeks?|months?|minutes?|hours?|steps?))|\b\d[\d,.]*\s*(?:million|billion)\b|[\d٠-٩][\d٠-٩,.]*\s*(?:مليون|مليار)|(?:\d+|[٠-٩]+)\s+من\s+(?:كل\s+)?(?:\d+|[٠-٩]+)\s+(?:أشخاص|مستخدمين|عملاء|متسوقين|مستهلكين|شركات)/i;
const PRICE = /\b(?:SAR|SR|USD|\$)\s?\d[\d,.]*|\d[\d,.]*\s?(?:SAR|riyals?)\b|[\d٠-٩][\d٠-٩,.]*\s*(?:ريال|ر\.س)/i;
const BRAND = /cloud\s*valley|wady|وادي\s*السحاب/i;
// A discount in an example offer ("15% off", "خصم 15%") is not a statistic.
const OFFER = /\b(?:save|get|enjoy|offer(?:ing)?|discount\w*)\s+(?:of\s+|up\s+to\s+)?[\d٠-٩]+\s?(?:%|٪)|[\d٠-٩]+\s?(?:%|٪)\s+(?:off|discount)\b|(?:خصم|خصمًا|وفر|وفّر|توفير)\s+(?:بنسبة\s+)?[\d٠-٩]+\s?(?:%|٪)/gi;
const statBad = s => {
  const t = String(s).replace(OFFICIAL_RATE, '').replace(OFFER, '');
  return STUDY.test(t) || PERCENT.test(t) || MULTIPLIER.test(t) || (REMOVE_PRICE_FIGURES && PRICE.test(t));
};
// Cloud Valley's own figures, timelines or results are never stated (unverified claims).
const brandClaimBad = s => BRAND.test(s) && /[\d٠-٩]/.test(s);
const TEMPLATE_HEADING = /\bdo(?:es)?\s+(?:things\s+)?differently\b|\bwhat\s+(?:actually\s+)?breaks\b|\bdeep\s+dive\b|\bnavigating\b[^:\n]*\blandscape\b|(?:يفعل|تفعل|يفعله|تفعله|يفعلون)[^\n]{0,40}بشكل\s+مختلف|الغوص\s+العميق|التنقل\s+في\s+(?:ال)?مشهد/i;
const GENERIC_HEADING = /^(?:introduction|overview|conclusion|in\s+conclusion|final\s+thoughts|summary|wrapping\s+up|the\s+bottom\s+line|مقدمة|المقدمة|نظرة\s+عامة|الخلاصة|خلاصة|الخاتمة|خاتمة|ملخص|الملخص|أفكار\s+ختامية|في\s+الختام)$/i;
const LEVANTINE_MONTHS = [
  ['كانون الثاني', 'يناير'], ['كانون الأول', 'ديسمبر'], ['تشرين الأول', 'أكتوبر'], ['تشرين الثاني', 'نوفمبر'],
  ['شباط', 'فبراير'], ['آذار', 'مارس'], ['نيسان', 'أبريل'], ['أيار', 'مايو'], ['حزيران', 'يونيو'],
  ['تموز', 'يوليو'], ['آب', 'أغسطس'], ['أيلول', 'سبتمبر']
];
const monthRe = name => new RegExp('(?<![\\u0600-\\u06FF])' + name.replace(/ /g, '\\s+') + '(?![\\u0600-\\u06FF])', 'g');
function saudiMonths(text) {
  let t = String(text);
  for (const [old, sa] of LEVANTINE_MONTHS) {
    const t2 = t.replace(monthRe(old), sa);
    if (t2 !== t) { fixed('used Saudi month names in Arabic'); t = t2; }
  }
  return t;
}

// ---------- Dashes: the site uses no long dashes anywhere ----------
const tidy = s => s
  .replace(/[ \t]+([,،.;؛:!?؟])/g, '$1')
  .replace(/([,،:])[ \t]*([,،.;؛:!?؟])/g, '$2')
  .replace(/[ \t]{2,}/g, ' ');
const HAS_DASH = s => /[—–]|--|\S[ \t]+-[ \t]+\S/.test(s);
function fixDashes(text, arabic, mode) {
  // mode: 'title' (first dash becomes a colon), 'bullet' (a short lead-in before the
  // first dash becomes "Term: ..."), or 'prose' (commas).
  const comma = arabic ? '، ' : ', ';
  let t = String(text)
    .replace(/([\d٠-٩])[ \t]*(?:[–—]|--)[ \t]*([\d٠-٩])/g, '$1' + (arabic ? ' إلى ' : ' to ') + '$2')
    .replace(/[ \t]*--[ \t]*/g, ' — ')
    .replace(/(\S)[ \t]+-[ \t]+(?=\S)/g, '$1 — ');
  let first = true;
  t = t.replace(/[ \t]*[—–][ \t]*/g, (m, offset) => {
    let sep = comma;
    if (first && mode === 'title' && !/:/.test(text)) sep = ': ';
    if (first && mode === 'bullet' && words(t.slice(0, offset)) <= 6 && !/:/.test(t.slice(0, offset))) sep = ': ';
    first = false;
    return sep;
  });
  return tidy(t).replace(/^[,،:]\s*/, '').replace(/[,،:]\s*$/, '').trim();
}

// ---------- Template headings get a plain descriptive form ----------
function fixTemplateHeading(text, arabic) {
  let t = text;
  if (!arabic) {
    t = t.replace(/\bnavigating\s+(?:the\s+)?(?:new|changing|evolving|shifting)?\s*landscape\s+of\s+([^:]+)/i, (m, what) => what.trim().replace(/^\w/, ch => ch.toUpperCase()) + ' Today');
    t = t.replace(/\bnavigating\s+(?:the\s+)?(.*?)\s*landscape\b[^:]*?(?=:|$)/i, (m, mid) => {
      const topic = mid.replace(/\b(?:saudi\s+arabia'?s|saudi\s+arabian|saudi|the\s+kingdom'?s|kingdom'?s|ksa'?s?|gulf|gcc)\b/gi, ' ')
        .replace(/^\s*(?:a|an|the)\s+/i, '').replace(/\b(?:dynamic|evolving|unique|changing|new|complex|shifting|modern|digital)\b/gi, ' ')
        .replace(/\bmarket\b/gi, ' ').replace(/\s+/g, ' ').trim();
      const saudiAlready = /saudi|kingdom|gulf|gcc/i.test(text.replace(m, ''));
      const where = saudiAlready ? '' : ' in Saudi Arabia';
      if (!topic) return saudiAlready ? 'How the Market Works' : 'The Market in Saudi Arabia';
      return 'The ' + topic.replace(/^\w/, ch => ch.toUpperCase()) + ' Market' + where;
    });
    t = t.replace(/\bwhat\s+(?:actually\s+)?breaks\b/i, 'What Goes Wrong');
    t = t.replace(/\bwhat\s+(.+?)\s+do(?:es)?\s+(?:things\s+)?differently\b/i, (m, who) => 'How ' + who + ' Work');
    t = t.replace(/\b(?:a\s+)?deep\s+dive\s+(?:into|on)\s+/i, 'Understanding ');
    t = t.replace(/\b(?:a\s+)?deep\s+dive\b:?\s*/i, '');
  } else {
    t = t.replace(/(?:ما\s+)?(?:الذي\s+)?(?:يفعله|تفعله|يفعل|تفعل|يفعلون)\s+(.+?)\s+بشكل\s+مختلف/, (m, who) => 'ممارسات ' + who.replace(/^ذوو(?=\s|$)/, 'ذوي'));
    t = t.replace(/الغوص\s+العميق\s+(?:في|داخل)\s+/, 'فهم ');
    t = t.replace(/الغوص\s+العميق:?\s*/, '');
    t = t.replace(/التنقل\s+في\s+المشهد/, 'السوق').replace(/التنقل\s+في\s+مشهد/, 'سوق');
  }
  return t.replace(/[ \t]{2,}/g, ' ').replace(/^[\s:،]+|[\s:،]+$/g, '').trim();
}

// ---------- Tables become bullets (the renderer has no tables) ----------
function tablesToBullets(md) {
  const lines = md.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|.*\|\s*$/.test(lines[i])) { out.push(lines[i]); continue; }
    fixed('turned a table into bullets');
    const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const isSep = l => /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && /-/.test(l);
    // A header row followed by a separator row is dropped.
    if (i + 1 < lines.length && isSep(lines[i + 1])) { i++; continue; }
    if (isSep(lines[i])) continue;
    const c = cells(lines[i]).filter(Boolean);
    if (c.length) out.push('- ' + (c.length > 1 ? c[0] + ': ' + c.slice(1).join(', ') : c[0]));
  }
  return out.join('\n');
}

// ---------- The FAQ section: "> question" then the answer on the next line ----------
function fixFaq(md, arabic) {
  const H = arabic ? FAQ_AR : FAQ_EN;
  const lines = md.split('\n');
  const starts = lines.map((l, i) => (l.trim() === H ? i : -1)).filter(i => i >= 0);
  if (!starts.length) return md;
  if (starts.length > 1) { for (const i of starts.slice(1)) lines[i] = ''; fixed('removed a repeated FAQ heading'); }
  const start = starts[0];
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##[ \t]/.test(lines[i])) { end = i; break; }
  }
  const blocks = lines.slice(start + 1, end).join('\n').split(/\n[ \t]*\n/).map(b => b.split('\n').filter(l => l.trim())).filter(b => b.length);
  const isQuestionLine = l => /^\s*>/.test(l) || /^\s*#{3,6}[ \t]+\S/.test(l) || /^\s*(?:Q|س)\s*[:.)]\s*\S/i.test(l)
    || (/[?؟]\s*$/.test(l) && chars(l) <= 220);
  const cleanQ = l => l.replace(/^\s*(?:>\s*)+/, '').replace(/^\s*#{2,6}[ \t]+/, '').replace(/^\s*(?:Q|س)\s*[:.)]\s*/i, '')
    .replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').replace(/[*_]/g, '').trim();
  const cleanA = l => l.replace(/^\s*(?:>\s*)+/, '').replace(/^\s*(?:A|ج)\s*[:.)]\s*/i, '').replace(/^\s*[-*]\s+/, '').trim();
  const entries = []; // in the original order: {qa: {q, a}} or {other: text}
  let pending = null;
  const closePending = () => { if (pending && !pending.a) fixed('removed a FAQ question without an answer'); pending = null; };
  for (const b of blocks) {
    if (isQuestionLine(b[0])) {
      closePending();
      let qLines = [b[0]];
      let rest = b.slice(1);
      if (/^\s*>/.test(b[0])) {
        // A question may run over several "> " lines; when the answer is quoted too,
        // the question ends at the first line ending with a question mark.
        const quoted = b.findIndex(l => !/^\s*>/.test(l));
        const qEnd = quoted === -1 ? b.length : quoted;
        const mark = b.slice(0, qEnd).findIndex(l => /[?؟]\s*$/.test(l));
        const cut = quoted === -1 ? (mark === -1 ? 1 : mark + 1) : (mark === -1 ? qEnd : mark + 1);
        qLines = b.slice(0, cut);
        rest = b.slice(cut);
        if (quoted === -1 && rest.length) fixed('took the FAQ answer out of the quote');
      }
      const q = qLines.map(cleanQ).join(' ').replace(/\s+/g, ' ').trim();
      const a = rest.map(cleanA).join(' ').replace(/\s+/g, ' ').trim();
      if (!q) continue;
      pending = { q, a };
      entries.push({ qa: pending });
      if (a) pending = null;
      continue;
    }
    if (pending && !pending.a) {
      pending.a = b.map(cleanA).join(' ').replace(/\s+/g, ' ').trim();
      pending = null;
      fixed('joined a FAQ answer to its question');
      continue;
    }
    entries.push({ other: b.join('\n') });
  }
  closePending();
  const seen = new Set();
  let kept = 0;
  const parts = [];
  for (const e of entries) {
    if (e.other !== undefined) { parts.push(e.other); continue; }
    if (!e.qa.a) continue;
    const key = e.qa.q.toLowerCase();
    if (seen.has(key)) { fixed('removed a repeated FAQ question'); continue; }
    seen.add(key);
    if (kept >= FAQ_KEEP) { fixed('kept the first ' + FAQ_KEEP + ' FAQ questions'); continue; }
    kept++;
    parts.push('> ' + e.qa.q + '\n' + e.qa.a);
  }
  const section = [H, ...parts].join('\n\n');
  return [lines.slice(0, start).join('\n'), section, lines.slice(end).join('\n')].filter(x => x.trim()).join('\n\n');
}

// After sentences were removed: a FAQ question left without its answer goes too.
function pruneFaq(md, arabic) {
  const H = arabic ? FAQ_AR : FAQ_EN;
  let inFaq = false;
  return md.split(/\n[ \t]*\n/).filter(block => {
    const first = block.split('\n')[0];
    if (/^##[ \t]/.test(first)) { inFaq = first.trim() === H; return true; }
    if (inFaq && block.split('\n').every(l => /^\s*>/.test(l))) { fixed('removed a FAQ question whose answer was removed'); return false; }
    return true;
  }).join('\n\n');
}

// Removes each sentence for which bad() is true; a bullet is removed whole.
// Headings are never touched here.
function dropSentences(md, bad, label) {
  const out = [];
  for (const block of md.split(/\n[ \t]*\n/)) {
    const kept = [];
    for (const line of block.split('\n')) {
      if (/^#{1,6}[ \t]/.test(line)) { kept.push(line); continue; }
      if (/^\s*-\s+/.test(line)) { if (bad(unlink(line))) { fixed(label); continue; } kept.push(line); continue; }
      const q = line.match(/^(\s*>\s?)?([\s\S]*)$/);
      const prefix = q[1] || '';
      const text = q[2];
      if (!text.trim()) { kept.push(line); continue; }
      const keep = sentencesOf(text).filter(s => {
        const isBad = !!s.trim() && bad(unlink(s));
        if (isBad) fixed(label);
        return !isBad;
      });
      if (keep.join('').trim()) kept.push(prefix + keep.join(' '));
    }
    out.push(kept.join('\n'));
  }
  return out.filter(b => b.trim()).join('\n\n');
}

// Headings and lines in the wrong language are removed.
function fixLanguage(md, arabic) {
  const lines = md.split('\n');
  const out = [];
  let dropUntilHeading = false;
  for (const line of lines) {
    if (/^##[ \t]/.test(line)) {
      dropUntilHeading = false;
      const wrong = arabic ? arCount(line) === 0 && latinCount(line) > 0 : arCount(line) > 0 && arCount(line) >= latinCount(line);
      if (wrong) { fixed('removed a section in the wrong language'); dropUntilHeading = true; continue; }
      out.push(line);
      continue;
    }
    if (dropUntilHeading) continue;
    if (!arabic && arCount(line) >= 15 && arCount(line) > latinCount(line)) { fixed('removed Arabic text from the English half'); continue; }
    if (arabic && arCount(line) === 0 && (line.match(/[A-Za-z]{2,}/g) || []).length >= 6) { fixed('removed English text from the Arabic half'); continue; }
    out.push(line);
  }
  return out.join('\n');
}

// The renderer splits on blank lines and looks only at how a block starts, so:
// headings stand alone, bullets and quotes start their own block, and outside the
// FAQ a quote is never glued to the next paragraph (that would turn it into a FAQ item).
function fixSpacing(md, arabic) {
  const H = arabic ? FAQ_AR : FAQ_EN;
  const kind = l => (!l.trim() ? 'blank' : /^##[ \t]/.test(l) ? 'head' : /^\s*-\s/.test(l) ? 'bullet' : /^\s*>/.test(l) ? 'quote' : 'text');
  const lines = md.split('\n');
  const out = [];
  let inFaq = false;
  let changed = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const k = kind(l);
    const prev = out.length ? kind(out[out.length - 1]) : 'blank';
    if (k === 'head') inFaq = l.trim() === H;
    let needBlank = false;
    if (prev !== 'blank' && k !== 'blank') {
      if (k === 'head' || prev === 'head') needBlank = true;
      else if (k === 'bullet' && prev !== 'bullet') needBlank = true;
      else if (prev === 'bullet' && k !== 'bullet') needBlank = true;
      else if (k === 'quote' && prev !== 'quote') needBlank = true;
      else if (prev === 'quote' && k === 'text' && !inFaq) needBlank = true;
    }
    if (needBlank) { out.push(''); changed = true; }
    out.push(l);
  }
  if (changed) fixed('separated headings, lists and quotes with blank lines');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// "> " is kept only for the summary block (the first block) and FAQ questions;
// any other quote becomes a plain paragraph.
function unquoteStray(md, arabic) {
  const H = arabic ? FAQ_AR : FAQ_EN;
  let inFaq = false;
  return md.split(/\n[ \t]*\n/).map((block, i) => {
    const first = block.split('\n')[0];
    if (/^##[ \t]/.test(first)) { inFaq = first.trim() === H; return block; }
    if (i === 0 || inFaq || !/^>/.test(first)) return block;
    fixed('turned a stray quote into a paragraph');
    return block.split('\n').map(l => l.replace(/^>\s?/, '')).join(' ').replace(/\s+/g, ' ').trim();
  }).join('\n\n');
}

function fixHalf(md, arabic) {
  let s = String(md || '').replace(/\r\n/g, '\n').replace(/\t/g, '  ').replace(/\u00a0/g, ' ');
  // Code, leaked header lines, separators, HTML.
  s = s.replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, () => { fixed('removed a code block'); return ''; });
  s = s.replace(/^[ \t]*(?:```|~~~).*$/gm, () => { fixed('removed a code fence'); return ''; });
  s = s.replace(/^\**(?:SERVICE|TITLE|EXCERPT|DESCRIPTION|READTIME)\**[ \t]*:.*$/gm, () => { fixed('removed header lines from the text'); return ''; });
  s = s.replace(/^[ \t]*(?:[-=]{2,}[ \t]*BODY[ \t]*[-=]*|([=\-*_])(?:[ \t]*\1){2,})[ \t]*$/gim, () => { fixed('removed separator lines (===, ---)'); return ''; });
  s = s.replace(/<!--[\s\S]*?-->/g, () => { fixed('removed an HTML comment'); return ''; });
  s = s.replace(/<\/?[a-zA-Z][^>\n]*>/g, () => { fixed('removed raw HTML tags'); return ''; });
  // The article pasted twice: cut at the second copy of its opening line.
  {
    const ls = s.split('\n');
    const first = ls.findIndex(l => l.trim().length >= 25);
    if (first !== -1) {
      const again = ls.findIndex((l, i) => i > first && l.trim() === ls[first].trim());
      if (again !== -1) { s = ls.slice(0, again).join('\n'); fixed('removed a second copy of the article'); }
    }
  }
  s = tablesToBullets(s);
  // Inline markup the renderer would print as literal characters.
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, () => { fixed('removed an image'); return ''; });
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, (m, t) => { fixed('removed bold'); return t; });
  s = s.replace(/__([^_\n]+?)__/g, (m, t) => { fixed('removed bold'); return t; });
  s = s.replace(/(^|[^*\w])\*(?![\s*])([^*\n]+?)(?<!\s)\*(?!\*)/gm, (m, a, t) => { fixed('removed italics'); return a + t; });
  s = s.replace(/(^|[\s(])_(?![\s_])([^_\n]+?)(?<!\s)_(?=[\s).,:;!?،؛؟]|$)/gm, (m, a, t) => { fixed('removed italics'); return a + t; });
  s = s.replace(/~~([^~\n]+)~~/g, '$1').replace(/\*\*/g, '');
  s = s.replace(/`([^`\n]+)`/g, (m, t) => { fixed('removed code formatting'); return t; }).replace(/`/g, '');
  // Heading names. The FAQ heading must be exact, once per language.
  if (!arabic) {
    s = s.replace(/^#{1,6}[ \t]*(?:FAQs?|Frequently[ \t]+Asked[ \t]+Questions?|Common[ \t]+Questions|Questions[ \t]+and[ \t]+Answers)(?:[ \t]+(?:about|on)[ \t]+[^\n]{0,60})?[ \t]*[:.]?[ \t]*$/gim,
      m => { if (m !== FAQ_EN) fixed('named the FAQ heading exactly'); return FAQ_EN; });
  } else {
    s = s.replace(/^#{1,6}[ \t]*(?:(?:ال)?أسئلة[ \t]+(?:ال)?(?:شائعة|متكررة|متداولة)|أسئلة[ \t]+وأجوبة|الأسئلة[ \t]+والأجوبة)(?:[ \t]+[^\n]{0,60})?[ \t]*[:.؟]?[ \t]*$/gm,
      m => { if (m !== FAQ_AR) fixed('named the Arabic FAQ heading exactly'); return FAQ_AR; });
  }
  // A single "#" title at the top repeats the title: removed. Any other "#" is a section.
  {
    const ls = s.split('\n');
    const firstText = ls.findIndex(l => l.trim());
    s = ls.map((l, i) => {
      if (!/^#[ \t]+\S/.test(l)) return l;
      fixed('fixed a "#" heading');
      return i === firstText ? null : l.replace(/^#[ \t]+/, '## ');
    }).filter(l => l !== null).join('\n');
  }
  s = fixFaq(s, arabic);
  s = s.replace(/^[ \t]*#{3,6}[ \t]+/gm, () => { fixed('turned ### headings into ## headings'); return '## '; });
  s = s.replace(/^[ \t]*##(?=[^#\s])/gm, '## ');
  // Lists: numbered lists, "*", "+" and "•" bullets, indents -> "- ".
  s = s.replace(/^[ \t]*(?:\d+[.)]|[*+•▪●])[ \t]+/gm, () => { fixed('turned numbered or starred lists into "- " bullets'); return '- '; });
  s = s.replace(/^[ \t]+-[ \t]+/gm, '- ').replace(/^-[ \t]{2,}/gm, '- ');
  // Quotes: ">>" and ">text" become "> text"; attribution lines ("> - Sarah, founder") go.
  s = s.replace(/^[ \t]*>(?:[ \t]*>)+[ \t]*/gm, () => { fixed('replaced ">>" with ">"'); return '> '; });
  s = s.replace(/^[ \t]*>(?=[^\s>])/gm, '> ');
  s = s.replace(/^[ \t]+>/gm, '>');
  {
    const blocks = s.split(/\n[ \t]*\n/).map(b => {
      const ls = b.split('\n');
      if (ls.length > 1 && ls.every(l => /^>/.test(l)) && /^>\s*[-—–]+\s*\S/.test(ls[ls.length - 1])) {
        fixed('removed an attributed quote (no invented testimonials)');
        return '';
      }
      return b;
    });
    s = blocks.join('\n\n');
  }
  // Generic and template headings.
  s = s.split('\n').map(line => {
    const m = line.match(/^(##[ \t]+)(.*)$/);
    if (!m) return line;
    const text = m[2].replace(/[:.؟?!]+$/, '').trim();
    if (GENERIC_HEADING.test(text)) { fixed('removed a generic heading'); return null; }
    if (TEMPLATE_HEADING.test(text)) {
      const better = fixTemplateHeading(m[2], arabic);
      if (!better) { fixed('removed a template heading'); return null; }
      if (!TEMPLATE_HEADING.test(better)) { fixed('renamed a template heading'); return m[1] + better; }
    }
    return line;
  }).filter(l => l !== null).join('\n');
  // Dashes, line by line (the "- " of a bullet and the "> " of a quote are kept).
  s = s.split('\n').map(line => {
    const m = line.match(/^(\s*-\s+|\s*>\s?|##[ \t]+)?([\s\S]*)$/);
    const prefix = m[1] || '';
    let rest = m[2];
    if (!HAS_DASH(rest)) return line;
    fixed('replaced long dashes');
    const mode = /^##/.test(prefix) ? 'title' : /^\s*-/.test(prefix) ? 'bullet' : 'prose';
    return prefix + fixDashes(rest, arabic, mode);
  }).join('\n');
  if (arabic) s = saudiMonths(s);
  s = dropSentences(s, statBad, 'removed an unsourced statistic');
  s = dropSentences(s, brandClaimBad, 'removed a Cloud Valley figure or promise');
  s = fixLanguage(s, arabic);
  s = s.replace(/\n{3,}/g, '\n\n');
  s = fixSpacing(s, arabic);
  s = unquoteStray(s, arabic);
  s = pruneFaq(s, arabic);
  s = s.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return fixLinks(s, arabic);
}

// Internal links: kept only when well formed, in this language, to a page in
// LINK_TARGETS (not this article), outside headings, FAQ questions and the
// summary block, and at most LINKS_MAX per language. Any other link becomes its
// anchor text, and broken link syntax is removed, so the site never shows raw
// brackets. Runs last, on the blocks as the site splits them.
function fixLinks(md, arabic) {
  const lang = arabic ? 'ar' : 'en';
  let kept = 0;
  const usedHrefs = new Set();
  // Broken link syntax: "[text](/en/x" without ")", "[text] (/en/x)", "[](...)",
  // "[text]( /en/x )", "text](/en/x)".
  const BROKEN_FULL = /\[([^[\]\n]*)\][ \t]*\(([^()\n]*)\)/g;
  const BROKEN_OPEN = /\[([^[\]\n]*)\](?:\(|[ \t]+\((?=\/|https?:))([^()\s]*)/g;
  const BROKEN_CLOSE = /\](?:\(|[ \t]+\((?=\/|https?:))[^()\s]*\)?/g;
  const tidyLine = t => t.replace(/(\S)[ \t]{2,}/g, '$1 ').replace(/[ \t]+([,،.;؛:!?؟])/g, '$1');
  return md.split(/\n[ \t]*\n/).map((block, bi) => {
    const lines = block.split('\n');
    // Lines where a link is never allowed: a heading, the "> " lines of a FAQ
    // question, and the summary block (the first block).
    let zone = 0;
    let where = '';
    if (/^\s*## /.test(block)) { zone = lines.length; where = 'in a heading'; }
    else if (/^\s*>/.test(block)) {
      const qEnd = lines.findIndex(l => !l.trimStart().startsWith('>'));
      if (qEnd > 0) { zone = qEnd; where = 'in a FAQ question'; }
    }
    if (bi === 0 && !where) { zone = lines.length; where = 'in the summary block'; }
    const keep = []; // kept links, held as placeholders while the rest is cleaned
    let broken = false;
    let out = lines.map((line, li) => {
      let unwrapped = false;
      let t = line.replace(LINK_RE, (m, anchor, href) => {
        const target = href.replace(/^\/(?:ar|en)(?=\/|$)/, '');
        const why = li < zone ? where
          : !anchor.trim() ? 'without text'
          : /^https?:/i.test(href) ? 'to another website'
          : !INTERNAL_HREF.test(href) ? 'with an address the site cannot use'
          : href.slice(1, 3) !== lang ? 'to the other language'
          : target === '/blog/' + slug ? 'to the article itself'
          : !LINK_TARGETS.includes(target) ? 'to a page that does not exist'
          : usedHrefs.has(href) ? 'repeated'
          : kept >= LINKS_MAX ? 'beyond the first ' + LINKS_MAX
          : '';
        if (why) { fixed(why === 'repeated' ? 'removed a repeated link' : 'removed a link ' + why); unwrapped = true; return anchor.trim(); }
        kept++;
        usedHrefs.add(href);
        keep.push(m);
        return '\u0000' + (keep.length - 1) + '\u0000';
      });
      const before = t;
      for (let i = 0; i < 3; i++) {
        t = t.replace(/!\[/g, '[')
          .replace(BROKEN_FULL, (m, anchor) => anchor.trim())
          .replace(BROKEN_OPEN, (m, anchor, href) => anchor.trim() + (href.match(/[.,;:!?،؛؟]+$/) || [''])[0])
          .replace(BROKEN_CLOSE, '');
      }
      if (t !== before) { fixed('removed a broken link'); broken = true; }
      return t !== before || unwrapped ? tidyLine(t) : t;
    });
    // After broken link syntax, stray square brackets in that block go too.
    if (broken) out = out.map(t => t.replace(/[[\]]/g, ''));
    return out.map(t => t.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[Number(i)])).join('\n');
  }).join('\n\n');
}

// ---------- 0. Bodies ----------
const MARKER = /<!--\s*ar\s*-->/i;
let enRaw = String(data.enBody || '');
let arRaw = String(data.arBody || '');
if (MARKER.test(enRaw)) { enRaw = enRaw.split(MARKER)[0]; fixed('removed Arabic text the English step added'); }
if (MARKER.test(arRaw)) { arRaw = arRaw.split(MARKER).pop(); fixed('removed English text the Arabic step echoed'); }
let en = fixHalf(enRaw, false);
let ar = fixHalf(arRaw, true);
// The summary block written without its "> " marks (seen in live Arabic output):
// when the other half opens with a summary and this half opens with 2 to 4 short
// lines in one block, those lines are the summary.
const opensWithSummary = half => (half.split(/\n[ \t]*\n/)[0] || '').split('\n').every(l => /^> \S/.test(l));
function restoreSummary(half, otherHalf, label) {
  if (opensWithSummary(half) || !opensWithSummary(otherHalf)) return half;
  const blocks = half.split(/\n[ \t]*\n/);
  const ls = (blocks[0] || '').split('\n');
  if (ls.length < 2 || ls.length > 4 || !ls.every(l => words(l) >= 5 && !/^(?:##|-\s|>)/.test(l))) return half;
  fixed('added the "> " marks to the ' + label + ' summary block');
  blocks[0] = ls.map(l => '> ' + l.trim()).join('\n');
  return blocks.join('\n\n');
}
ar = restoreSummary(ar, en, 'Arabic');
en = restoreSummary(en, ar, 'English');

// ---------- 0b. Frontmatter text ----------
const plain = s => unlink(String(s == null ? '' : s).replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '')).replace(/\r?\n/g, ' ').replace(/[*_`#]/g, '').replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim();
for (const k of ['title', 'titleAr', 'excerpt', 'excerptAr', 'description', 'descriptionAr']) {
  const arabic = /Ar$/.test(k);
  let v = plain(fm[k]);
  if (HAS_DASH(v)) { v = fixDashes(v, arabic, /title/.test(k) ? 'title' : 'prose'); fixed('replaced long dashes in ' + k); }
  if (arabic) v = saudiMonths(v);
  if (!/title/.test(k)) {
    const parts = sentencesOf(v);
    const keep = parts.filter(x => !statBad(x) && !brandClaimBad(x));
    if (keep.length && keep.length < parts.length) { v = keep.join(' '); fixed('removed a statistic from ' + k); }
  }
  fm[k] = v;
}
if (!fm.title && data.topic && !AR_LETTER.test(data.topic)) { fm.title = plain(data.topic); fixed('title taken from the topic'); }
if (fm.dateAr) fm.dateAr = saudiMonths(fm.dateAr);
for (const k of ['title', 'titleAr']) if (chars(fm[k]) > TITLE_MAX) { fm[k] = cutWords(fm[k], TITLE_MAX); fixed('shortened ' + k); }
// Search descriptions: cut a long one at a sentence (or a word); fill a missing one
// from the excerpt or from the summary block at the top of the article.
const summaryText = half => {
  const first = (half.split(/\n[ \t]*\n/)[0] || '');
  return first.split('\n').every(l => /^>/.test(l)) ? first.replace(/^>\s?/gm, '').replace(/\s+/g, ' ').trim() : '';
};
const fitDescription = s => {
  const str = plain(s);
  if (chars(str) <= DESCRIPTION_MAX) return str;
  // 1. whole sentences; 2. up to the last comma; 3. whole words.
  let acc = '';
  for (const part of sentencesOf(str)) { const next = acc ? acc + ' ' + part : part; if (chars(next) <= DESCRIPTION_MAX) acc = next; else break; }
  if (chars(acc) >= DESCRIPTION_MIN) return acc;
  const head = [...str].slice(0, DESCRIPTION_MAX).join('');
  const comma = Math.max(head.lastIndexOf(','), head.lastIndexOf('،'));
  if (comma > 0 && chars(head.slice(0, comma)) >= DESCRIPTION_MIN) return head.slice(0, comma).trim() + '.';
  return cutWords(str, DESCRIPTION_MAX - 1) + '.';
};
for (const [k, ex, half] of [['description', 'excerpt', en], ['descriptionAr', 'excerptAr', ar]]) {
  let v = fm[k];
  if (chars(v) > DESCRIPTION_MAX) { v = fitDescription(v); fixed('shortened ' + k + ' to ' + DESCRIPTION_MAX + ' characters or fewer'); }
  if (chars(v) < DESCRIPTION_MIN) {
    const from = [fm[ex], summaryText(half)].map(fitDescription).find(x => chars(x) >= DESCRIPTION_MIN);
    if (from) { v = from; fixed(k + ' filled from the ' + (from === fitDescription(fm[ex]) ? 'excerpt' : 'summary')); }
  }
  fm[k] = v;
  if (!fm[ex] && v) { fm[ex] = v; fixed(ex + ' taken from the description'); }
}

// ---------- Write the file (same format as the existing articles) ----------
// The site's parser strips one pair of surrounding double quotes, so an inner
// double quote becomes a typographic one and the value stays on one line.
const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '’').replace(/\r?\n/g, ' ').trim() + '"';
const fmLines = [
  'title: ' + q(fm.title),
  'titleAr: ' + q(fm.titleAr),
  'excerpt: ' + q(fm.excerpt),
  'excerptAr: ' + q(fm.excerptAr),
  'description: ' + q(fm.description),
  'descriptionAr: ' + q(fm.descriptionAr),
  'num: ' + fm.num,
  'numAr: ' + fm.numAr,
  'kicker: ' + q(fm.kicker),
  'kickerAr: ' + q(fm.kickerAr),
  'date: ' + q(fm.date),
  'dateAr: ' + q(fm.dateAr),
  'isoDate: ' + fm.isoDate,
  'readTime: ' + q(fm.readTime),
  'readTimeAr: ' + q(fm.readTimeAr),
  'serviceNum: ' + fm.serviceNum,
];
const body = en + '\n\n<!-- AR -->\n\n' + ar;
const fileContent = '---\n' + fmLines.join('\n') + '\n---\n\n' + body + '\n';

// ---------- 1. Frontmatter ----------
for (const k of ['title', 'titleAr', 'excerpt', 'excerptAr', 'description', 'descriptionAr']) {
  if (!String(fm[k] || '').trim()) fail('frontmatter: ' + (/Ar$/.test(k) ? 'Arabic ' : '') + k + ' is missing');
}
if (fm.titleAr && !AR_LETTER.test(fm.titleAr)) fail('frontmatter: titleAr is not in Arabic');
if (fm.title && arCount(fm.title) > latinCount(fm.title)) fail('frontmatter: the English title is in Arabic');
if (!/^0[1-8]$/.test(String(fm.serviceNum || ''))) fail('frontmatter: serviceNum is not 01 to 08');
if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fm.isoDate || ''))) fail('frontmatter: isoDate is not yyyy-MM-dd');
for (const k of ['description', 'descriptionAr']) {
  if (chars(fm[k]) > DESCRIPTION_MAX) fail(k + ' is ' + chars(fm[k]) + ' characters (max ' + DESCRIPTION_MAX + ')' + (k === 'descriptionAr' ? ' (Arabic)' : ''));
}
for (const k of ['title', 'titleAr']) if (chars(fm[k]) > TITLE_MAX) fail(k + ' is longer than ' + TITLE_MAX + ' characters');
// Read the file back the way the site does (src/lib/blog-data.ts).
{
  const m = fileContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) fail('frontmatter block cannot be read by the site');
  else {
    const meta = {};
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([a-zA-Z][a-zA-Z0-9_]*):\s*(.*)$/);
      if (!kv) { fail('frontmatter line the site cannot read: ' + line.slice(0, 40)); continue; }
      meta[kv[1]] = kv[2].trim().replace(/^"(.*)"$/, '$1');
    }
    const asWritten = v => q(v).slice(1, -1);
    for (const k of ['title', 'titleAr', 'description', 'descriptionAr', 'excerpt', 'excerptAr']) {
      if (meta[k] !== asWritten(fm[k])) fail('frontmatter value ' + k + ' changes when the site reads it');
    }
  }
}

// ---------- 2. Address ----------
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60) {
  fail('the article address "' + slug + '" is empty or invalid (the English title must contain English words)');
} else if (Array.isArray(existingSlugs) && existingSlugs.includes(slug)) {
  fail('an article with the address "' + slug + '" already exists: write a clearly different English title');
}

// ---------- 3. Body: length, language, summary block, FAQ ----------
if (words(unlink(en)) < MIN_WORDS_EN) fail('English part has only ' + words(unlink(en)) + ' words (the output may be cut off)');
if (words(unlink(ar)) < MIN_WORDS_AR || arCount(unlink(ar)) < 4 * latinCount(unlink(ar))) fail('Arabic part is missing, too short or not in Arabic');
for (const [half, label, faq] of [[en, 'English', FAQ_EN], [ar, 'Arabic', FAQ_AR]]) {
  const blocks = half.split(/\n[ \t]*\n/);
  const first = blocks[0] || '';
  const firstLines = first.split('\n');
  if (!firstLines.every(l => /^> \S/.test(l)) || words(first) < SUMMARY_MIN_WORDS) {
    fail(label + ' part does not open with the summary block (2 to 4 lines starting with "> ", 60 to 90 words)');
  }
  const faqCount = (half.match(new RegExp('^' + faq + '[ \\t]*$', 'gm')) || []).length;
  if (faqCount !== 1) fail(label + ' part has ' + faqCount + ' FAQ headings "' + faq + '" (must be exactly 1)');
  let inFaq = false;
  let qa = 0;
  for (const b of blocks) {
    const ls = b.split('\n');
    if (/^##[ \t]/.test(ls[0])) { inFaq = ls[0].trim() === faq; continue; }
    if (!inFaq || !/^>/.test(ls[0])) continue;
    const qEnd = ls.findIndex(l => !/^>/.test(l));
    if (qEnd > 0) qa++;
  }
  if (faqCount === 1 && qa < FAQ_MIN) fail(label + ' FAQ has ' + qa + ' questions written as "> question" + answer line (needs 3)');
}

// ---------- 4. What the website test checks (tests/content.test.mjs) ----------
const SITE_RULES = [
  [/\*\*[^*\n]+\*\*/, 'bold **text**'],
  [/(^|[^*])\*[^*\s][^*\n]*\*(?!\*)/m, 'italic *text*'],
  [/^#{3,}\s/m, '### heading'],
  [/^\|.*\|\s*$/m, 'table'],
  [/!\[[^\]]*\]\(/, 'image'],
  [/```/, 'code fence'],
  [/^>>/m, 'a line starting with >>'],
  [/^={3,}\s*$/m, 'a === separator line'],
];
for (const [re, label] of SITE_RULES) if (re.test(body)) fail('body contains ' + label + ' (the site cannot show it)');
if ((body.match(/<!-- AR -->/g) || []).length !== 1) fail('the <!-- AR --> marker must appear exactly once');
if (/^# /m.test(body)) fail('body contains a "#" heading');
// Links, checked the way the site test does (tests/content.test.mjs) plus this
// workflow's own limits. Whatever looks like a link and is not an allowed one
// fails the post, so a file the site test would reject is never pushed.
for (const [lang, half] of [['en', en], ['ar', ar]]) {
  const label = lang === 'en' ? 'English' : 'Arabic';
  let n = 0;
  half.split(/\r?\n\r?\n+/).map(b => b.trim()).filter(Boolean).forEach((block, bi) => {
    if (block.includes('![')) fail(label + ' part contains an image (the automation adds none)');
    const lines = block.split(/\r?\n/);
    let zone = '';
    if (block.startsWith('## ')) zone = block;
    else if (block.startsWith('>')) {
      const qEnd = lines.findIndex(l => !l.trimStart().startsWith('>'));
      if (qEnd > 0) zone = lines.slice(0, qEnd).join('\n');
    }
    if (bi === 0 && !zone) zone = block;
    if (/\[[^\]\n]*\]\(/.test(zone)) fail(label + ' part has a link in a heading, a FAQ question or the summary block');
    const rest = block.replace(LINK_RE, '');
    if (/\]\(|\]\s+\((\/|https?:)/.test(rest)) fail(label + ' part has a broken link near: "' + (rest.match(/.{0,30}\]\s*\(.{0,30}/) || [''])[0] + '"');
    for (const [, anchor, href] of block.matchAll(LINK_RE)) {
      n++;
      const target = href.replace(/^\/(?:ar|en)/, '');
      if (!anchor.trim()) fail(label + ' part has a link without text: ' + href);
      if (!INTERNAL_HREF.test(href) || !href.startsWith('/' + lang + '/') || !LINK_TARGETS.includes(target) || target === '/blog/' + slug) {
        fail(label + ' part links to an address that is not allowed: ' + href);
      }
    }
  });
  if (n > LINKS_MAX) fail(label + ' part has ' + n + ' links (at most ' + LINKS_MAX + ')');
}
// Titles, excerpts and descriptions are shown as plain text.
for (const [k, v] of Object.entries(fm)) if (/\]\(|!\[/.test(String(v == null ? '' : v))) fail('frontmatter ' + k + ' contains a link or an image');
if (/<\/?[a-zA-Z][^>]*>/.test(body.replace('<!-- AR -->', ''))) fail('body contains raw HTML');

// ---------- 5. Owner rules: dashes, statistics, month names, claims ----------
if (/[—–]/.test(fileContent)) fail('contains a long dash (— or –)');
for (const block of body.split(/\n[ \t]*\n/)) {
  const snippet = block.replace(/\s+/g, ' ').trim().slice(0, 70);
  const label = AR_LETTER.test(block) ? ' (Arabic)' : '';
  if (statBad(block)) fail('states a statistic without a source' + label + ': "' + snippet + '"');
  if (brandClaimBad(block)) fail('states a Cloud Valley figure or promise' + label + ': "' + snippet + '"');
}
for (const [old] of LEVANTINE_MONTHS) if (monthRe(old).test(ar + fm.dateAr)) fail('Arabic uses a non-Saudi month name: ' + old);

// ---------- 6. Headings and language ----------
for (const h of body.match(/^##[ \t]+.*$/gm) || []) {
  const text = h.replace(/^##[ \t]+/, '').replace(/[:.؟?!]+$/, '').trim();
  if (GENERIC_HEADING.test(text)) fail('uses a generic heading: "' + text + '"');
  else if (TEMPLATE_HEADING.test(text)) fail('uses a template heading: "' + text.slice(0, 60) + '"');
}
for (const line of unlink(en).split('\n')) {
  if (arCount(line) >= 15 && arCount(line) > latinCount(line)) fail('English part contains Arabic text: "' + line.trim().slice(0, 60) + '"');
}
for (const h of ar.match(/^##[ \t]+.*$/gm) || []) if (!AR_LETTER.test(h)) fail('Arabic part has a heading that is not in Arabic: "' + h.slice(3, 60) + '"');

// Which writing attempt this is (for the record).
let attempt = 1;
try {
  const prev = $('Retry Writing?').first(0);
  if (prev && prev.json && prev.json.topic === data.topic && prev.json.retry) attempt = prev.json.attempt + 1;
} catch (e) { /* first attempt */ }

return [{
  json: {
    qualityPassed: issues.length === 0,
    qualityIssues: issues,
    qualityReport: issues.length ? issues.join('; ') : 'all checks passed',
    autoFixes,
    attempt,
    fileContent,
    contentLength: fileContent.length,
    slug,
    topic: data.topic,
    rowNumber: data.rowNumber,
    colA: data.colA,
    colB: data.colB,
    colC: data.colC,
    todayDate: data.todayDate,
    service: data.service,
    articleTitle: fm.title || data.topic,
    enTitle: fm.title,
    enExcerpt: fm.excerpt,
    arTitle: fm.titleAr,
    arExcerpt: fm.excerptAr
  }
}];
