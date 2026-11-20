// Parses the English answer: SERVICE / TITLE / EXCERPT / DESCRIPTION / READTIME
// header, then the body after ===BODY===. An empty or unreadable answer no longer
// stops the run: the Quality Gate fails it and "Decide Retry" asks Gemini again.
const raw = String($input.first().json.text || '');
let clean = raw.replace(/\r\n/g, '\n').trim();
if (clean.startsWith('```')) {
  clean = clean.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
}

// The model sometimes mangles the body marker (writes "---BODY", glues it to the
// first heading, or drops it entirely). Split robustly with layered fallbacks.
function splitHeaderBody(text) {
  const m = text.match(/[-=]{2,}\s*BODY(?:\s*[-=]{2,})?/i);
  if (m) { const i = text.indexOf(m[0]); return [text.slice(0, i), text.slice(i + m[0].length)]; }
  const rt = text.match(/^READTIME:.*$/mi);
  if (rt) { const i = text.indexOf(rt[0]) + rt[0].length; return [text.slice(0, i), text.slice(i)]; }
  const h = text.match(/^##\s.*$/m);
  if (h) { const i = text.indexOf(h[0]); return [text.slice(0, i), text.slice(i)]; }
  return [text, ''];
}

const [header, bodyRaw] = splitHeaderBody(clean);
const body = bodyRaw.trim()
  .replace(/^[-=]{2,}\s*BODY\s*[-=]{0,}\s*/i, '')
  .replace(/^[-=]{3,}\s*/, '')
  .trim();

function field(name) {
  const m = header.match(new RegExp('^\\**' + name + '\\**:\\s*(.+)$', 'mi'));
  return m ? m[1].trim() : '';
}

const validServices = ['website-design','search-engine-optimization','content-production','social-media-management','mobile-app-design','brand-identity','ecommerce-design','digital-marketing'];
let service = field('SERVICE').toLowerCase().replace(/[^a-z-]/g, '');
if (!validServices.includes(service)) service = 'content-production';

let readMin = parseInt(field('READTIME'), 10);
if (!readMin || readMin < 1) readMin = 7;

const ctx = $('Find First Pending Topic').first().json;
// On a rewrite, pass the Quality Gate's problems on to the Arabic step too.
let retryFeedback = '';
try {
  const d = $('Decide Retry').first().json;
  if (d && d.retry && d.topic === ctx.topic) retryFeedback = d.retryFeedback;
} catch (e) { /* first draft */ }

return [{ json: {
  topic: ctx.topic,
  rowNumber: ctx.rowNumber,
  colA: ctx.colA,
  colB: ctx.colB,
  colC: ctx.colC,
  service,
  enTitle: field('TITLE'),
  enExcerpt: field('EXCERPT'),
  enDescription: field('DESCRIPTION'),
  enReadMin: readMin,
  enBody: body,
  // The brief for the Arabic step: links shown as their words only, so the Arabic
  // writer chooses its own /ar/ links instead of copying the /en/ ones.
  enBrief: body.replace(/\[([^[\]\n]+)\]\(([^()\s]+)\)/g, '$1'),
  retryFeedback,
} }];
