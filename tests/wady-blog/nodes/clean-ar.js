// Parses the Arabic answer (TITLE / EXCERPT / DESCRIPTION / READTIME, then the
// body after ===BODY===). Like the English step, an empty answer does not stop
// the run: the Quality Gate fails it and only the Arabic step is asked again.
const raw = String($input.first().json.text || '');
let clean = raw.replace(/\r\n/g, '\n').trim();
if (clean.startsWith('```')) {
  clean = clean.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
}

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

const en = $('Clean English Output').first().json;
let readMin = parseInt(field('READTIME'), 10);
if (!readMin || readMin < 1) readMin = en.enReadMin;

return [{ json: {
  ...en,
  arTitle: field('TITLE'),
  arExcerpt: field('EXCERPT'),
  arDescription: field('DESCRIPTION'),
  arReadMin: readMin,
  arBody: body,
} }];
