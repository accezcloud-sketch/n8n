// Offline tests for the draft Wady workflow. No network, no n8n.
// Usage: node test.cjs   (reads the draft JSON, the original record and the site repo, writes only under ./out)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { runCode, evalExpr, runPipeline } = require('./harness.cjs');

const HERE = __dirname;
const DRAFT = path.join(HERE, '..', '..', 'workflows', 'wady-blog-auto-deploy.json');
const ORIG = path.join(HERE, 'wady-blog-auto-deploy.before.json');
// The site worktree with the inline-link rules (read only: files are copied into ./out).
const SITE = process.env.SITE_REPO || '/Users/ali/Desktop/Waddy Cloud/cloudvalley';
const BLOG = path.join(SITE, 'src/content/blog');
const OUT = path.join(HERE, 'out');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let failures = 0, count = 0;
const ok = (cond, msg) => { count++; console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };
const section = t => console.log('\n# ' + t);

const wf = JSON.parse(fs.readFileSync(DRAFT, 'utf8'));
const orig = JSON.parse(fs.readFileSync(ORIG, 'utf8'));
const ALL_SLUGS = fs.readdirSync(BLOG).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, ''));
const SAMPLE_SLUG = 'case-studies-your-secret-weapon-for-clients';
const OTHER_SLUGS = ALL_SLUGS.filter(s => s !== SAMPLE_SLUG);

// ===================================================================
section('Structure, node types, credentials');
ok(JSON.stringify(Object.keys(wf)) === JSON.stringify(Object.keys(orig)), 'same top-level keys as the original: ' + Object.keys(wf).join(', '));
ok(wf.active === false, 'workflow is inactive');
const names = new Set(wf.nodes.map(n => n.name));
ok(names.size === wf.nodes.length, 'node names are unique');
ok(new Set(wf.nodes.map(n => n.id)).size === wf.nodes.length, 'node ids are unique');
const accez = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'workflows', 'accez-blog-auto-deploy.json'), 'utf8'));
const knownTypes = new Set([...orig.nodes, ...accez.nodes].map(n => n.type + '@' + n.typeVersion));
const unknown = wf.nodes.filter(n => !knownTypes.has(n.type + '@' + n.typeVersion)).map(n => n.name + ' ' + n.type + '@' + n.typeVersion);
ok(unknown.length === 0, 'every node type and version already exists in the Wady or Accez workflows ' + unknown.join(', '));
const credsOf = list => new Set(list.flatMap(n => Object.entries(n.credentials || {}).map(([k, v]) => k + ':' + v.id + ':' + v.name)));
const origCreds = credsOf(orig.nodes);
const draftCreds = credsOf(wf.nodes);
ok([...draftCreds].every(c => origCreds.has(c)) && [...origCreds].every(c => draftCreds.has(c)), 'the same credential references, none added: ' + [...draftCreds].join(' | '));
for (const n of orig.nodes) {
  const d = wf.nodes.find(x => x.id === n.id);
  if (d && n.credentials) ok(JSON.stringify(d.credentials) === JSON.stringify(n.credentials), 'credentials unchanged on ' + n.name);
}
const bad = [];
for (const [from, c] of Object.entries(wf.connections)) {
  if (!names.has(from)) bad.push('source ' + from);
  for (const outs of Object.values(c)) for (const list of outs) for (const t of list) if (!names.has(t.node)) bad.push(from + ' -> ' + t.node);
}
ok(bad.length === 0, 'every connection references existing nodes ' + bad.join(', '));
const text = JSON.stringify(wf);
ok(!/api[_-]?key|access[_-]?token|"password"|Bearer /i.test(text.replace(/apiKey|accessToken/g, '')), 'no secrets in parameters');
const fbMsgValue = wf.nodes.find(n => n.name === 'Build Facebook Message').parameters.assignments.assignments[0].value;
ok(!/[—–]/.test(fbMsgValue), 'Facebook message template has no long dashes');
for (const n of wf.nodes.filter(n => n.type === 'n8n-nodes-base.code')) {
  try { new Function('$input', '$', '$now', 'DateTime', 'items', '$runIndex', 'return (function () {\n' + n.parameters.jsCode + '\n})();'); ok(true, 'code parses: ' + n.name); }
  catch (e) { ok(false, 'code parses: ' + n.name + ' ' + e.message); }
}

// ===================================================================
// Gemini answers built from a real published article, with the defects seen in
// the site's history injected (long dashes, >>, ===, bold, links, ###, numbered
// lists, FAQ with a blank line, quoted answers, repeated FAQ, statistics, Levantine
// months, a long description, an invented testimonial, a pasted-twice article).
// The sample stands in for a fresh draft from the writer, so links already
// added to the published article are stripped back to their anchor text.
const raw = fs.readFileSync(path.join(BLOG, SAMPLE_SLUG + '.md'), 'utf8').replace(/\[([^\]]+)\]\((?:\/(?:en|ar)\/[^)]*)\)/g, '$1');
const bodyAll = raw.replace(/^---[\s\S]*?\n---\n/, '');
const [EN_BODY_RAW, AR_BODY_RAW] = bodyAll.split('<!-- AR -->').map(s => s.trim());
// Two valid internal links per language (a paragraph and a list item), as the writer is now asked to add.
const LINKED_SLUG = 'leverage-reviews-to-boost-online-sales';
const EN_LINKS = ['[digital marketing](/en/services/digital-marketing)', '[customer reviews](/en/blog/' + LINKED_SLUG + ')'];
const AR_LINKS = ['[التسويق الرقمي](/ar/services/digital-marketing)', '[تقييمات العملاء](/ar/blog/' + LINKED_SLUG + ')'];
const EN_BODY = EN_BODY_RAW.replace('like digital marketing.', 'like ' + EN_LINKS[0] + '.')
  .replace('endorsing your work.', 'endorsing your work, much like ' + EN_LINKS[1] + '.');
const AR_BODY = AR_BODY_RAW.replace('مثل التسويق الرقمي.', 'مثل ' + AR_LINKS[0] + '.')
  .replace('يؤيد عملك.', 'يؤيد عملك، تمامًا مثل ' + AR_LINKS[1] + '.');
const LINK_RE = /\[([^[\]\n]+)\]\(([^()\s]+)\)/g;
const linksIn = t => [...String(t).matchAll(LINK_RE)].map(m => m[0]);
const en = (extra = {}) => [
  'SERVICE: digital-marketing',
  'TITLE: ' + (extra.title || 'Case Studies — Your Secret Weapon for Clients'),
  'EXCERPT: Showcase real results with compelling case studies — prove your value and attract new clients.',
  'DESCRIPTION: ' + (extra.description || 'Learn how to leverage client success stories in case studies to demonstrate your digital marketing expertise, build trust with Saudi buyers and win more business in Riyadh and Jeddah this year.'),
  'READTIME: 7',
  '===BODY===',
  extra.body || (EN_BODY
    .replace('## What is a Digital Marketing Case Study?', '### What is a **Digital Marketing** Case Study?')
    .replace('Ensure you have their permission', 'Ensure — always — you have their [written permission](https://example.com/permission)')
    .replace('> How often should I update my case studies?\n', '> How often should I update my case studies?\n\n')
    .replace('## Frequently Asked Questions', '## FAQs')
    .replace('In the Gulf region, where trust', 'A recent survey found that 87% of buyers read reviews first. In the Gulf region, where trust')
    .replace('## Where to Showcase Your Case Studies', '> Case studies changed our pipeline.\n> — Sarah, founder\n\n>> Remember: proof beats promises.\n\n## Where to Showcase Your Case Studies')
    + '\n\n===\n')
].join('\n');
const ar = (extra = {}) => [
  'TITLE: ' + (extra.title || 'دراسات الحالة — سلاحك السري لجذب العملاء'),
  'EXCERPT: اعرض نتائج حقيقية مع دراسات حالة قوية لإثبات قيمتك وجذب عملاء جدد.',
  'DESCRIPTION: اكتشف كيف تحول دراسات الحالة الوعود المجردة إلى أدلة ملموسة للنجاح، وتعزز الثقة، وتجذب العملاء المحتملين في سوق السعودية والخليج، مع خطوات عملية تبدأ بها هذا الشهر.',
  'READTIME: 6',
  '===BODY===',
  extra.body || (AR_BODY
    .replace('## الأسئلة الشائعة', '## أسئلة متكررة')
    .replace('ابدأ بتحديد عميل', 'في شهر آذار الماضي — ابدأ بتحديد عميل')
    + '\n\nThis English sentence should not be here because the Arabic half must be Arabic only.\n\n## الأسئلة الشائعة\n\n> كيف أقنع العميل بالموافقة على دراسة حالة؟\nابدأ المحادثة مبكرًا.\n')
].join('\n');

const ROWS = (topic = 'Case Studies: Your Secret Weapon for Clients') => [
  { row_number: 2, Topic: 'An older topic about logos', Status: 'used', 'Date Used': '2026-11-17' },
  { row_number: 3, Topic: topic, Status: 'pending', 'Date Used': '' },
  { row_number: 4, Topic: 'Choosing the right colours for a Saudi restaurant brand', Status: 'pending', 'Date Used': '' }
];
const parseFile = file => {
  const m = file.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) { const kv = line.match(/^([a-zA-Z][a-zA-Z0-9_]*):\s*(.*)$/); if (kv) meta[kv[1]] = kv[2].trim().replace(/^"(.*)"$/, '$1'); }
  return { meta, body: m[2] };
};
// Runs the website's own tests/content.test.mjs against a folder holding only the given files.
// Articles the files link to, and the articles those link to, are copied in too (read from SITE).
function siteTest(files, label, linked = []) {
  const dir = path.join(OUT, 'site-' + label);
  fs.mkdirSync(path.join(dir, 'src/content/blog'), { recursive: true });
  // Copy the linked articles and, in turn, every article they link to, so all
  // addresses in the folder exist (the site's articles link to each other).
  const todo = [...linked], seen = new Set();
  for (const content of Object.values(files))
    for (const m of content.matchAll(/\]\(\/(?:en|ar)\/blog\/([a-z0-9-]+)\)/g)) todo.push(m[1]);
  const own = new Set(Object.keys(files).map(n => n.replace(/\.md$/, '')));
  while (todo.length) {
    const s = todo.pop();
    if (seen.has(s) || own.has(s) || !fs.existsSync(path.join(BLOG, s + '.md'))) continue;
    seen.add(s);
    const text = fs.readFileSync(path.join(BLOG, s + '.md'), 'utf8');
    fs.writeFileSync(path.join(dir, 'src/content/blog', s + '.md'), text);
    for (const m of text.matchAll(/\]\(\/(?:en|ar)\/blog\/([a-z0-9-]+)\)/g)) todo.push(m[1]);
  }
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'src/content/blog', name), content);
  // The site test also checks the cover pictures, which it loads from src/lib/cover-art.ts.
  fs.mkdirSync(path.join(dir, 'src/lib'), { recursive: true });
  fs.copyFileSync(path.join(SITE, 'src/lib/cover-art.ts'), path.join(dir, 'src/lib/cover-art.ts'));
  // The site test's own sample uses public/wady-logo.png: copy it (read from SITE, written under ./out).
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  fs.copyFileSync(path.join(SITE, 'public/wady-logo.png'), path.join(dir, 'public/wady-logo.png'));
  try {
    execFileSync(process.execPath, ['--test', path.join(SITE, 'tests/content.test.mjs')], { cwd: dir, stdio: 'pipe' });
    return { pass: true, out: '' };
  } catch (e) { return { pass: false, out: String(e.stdout || '') + String(e.stderr || '') }; }
}

// ===================================================================
section('(b) Happy path: a draft full of known defects (dashes, **bold**, >160 description, >>, ===, ###, numbered list, stats) is auto-fixed and published on the first attempt');
let r = runPipeline(DRAFT, { rows: ROWS(), githubList: OTHER_SLUGS, answers: { en: [en()], ar: [ar()] } });
ok(r.status === 'published', 'published (status ' + r.status + ')' + (r.gates[0] ? ' issues: ' + r.gates[0].qualityReport : ''));
ok(r.gates.length === 1, 'first attempt, no rewrite (' + r.gates.length + ' gate runs)');
const push = r.pushes[0] || {};
const file = push.fileContent || '';
fs.writeFileSync(path.join(OUT, 'sample-published.md'), file);
ok(push.filePath === 'src/content/blog/case-studies-your-secret-weapon-for-clients.md', 'file path ' + push.filePath);
ok(push.branch === 'master', 'pushed to master');
const { meta, body } = parseFile(file);
const [enB, arB] = body.split('<!-- AR -->');
ok(!/[—–]/.test(file), 'no long dashes anywhere in the file');
ok(meta.title === 'Case Studies: Your Secret Weapon for Clients', 'title dash became a colon: ' + meta.title);
ok([...meta.description].length <= 160 && [...meta.descriptionAr].length <= 160, 'descriptions are 160 characters or fewer (' + [...meta.description].length + ', ' + [...meta.descriptionAr].length + ')');
ok(!/87%|survey/i.test(file), 'unsourced statistic removed');
ok(!/40%|25%/.test(file), 'example percentages removed too');
ok(!/Sarah|changed our pipeline/.test(file), 'invented attributed testimonial removed');
ok(/^Remember: proof beats promises\.$/m.test(enB), 'a stray ">>" quote became a plain paragraph');
ok(/demonstrate your digital marketing expertise\.$/m.test(file.split('\n').find(l => l.startsWith('description:')).replace(/"$/, '')), 'long description cut at a comma, not mid-phrase: ' + meta.description);
ok(!/^>>/m.test(file) && !/^={3,}\s*$/m.test(file), 'no ">>" lines and no "===" lines');
ok(!/\*\*|^###/m.test(file), 'no bold or ### headings');
ok(JSON.stringify(linksIn(enB)) === JSON.stringify(EN_LINKS) && JSON.stringify(linksIn(arB)) === JSON.stringify(AR_LINKS),
  'the 2 valid internal links per language are kept unchanged: ' + linksIn(body).join(' '));
ok(!/example\.com/.test(file) && /written permission to share/.test(enB) && r.gates[0].autoFixes.includes('removed a link to another website'), 'the external link became plain text');
ok(!/^\s*\d+\.\s/m.test(body), 'numbered list became bullets');
ok((enB.match(/^## Frequently Asked Questions$/gm) || []).length === 1, 'exactly one English FAQ heading (was "## FAQs")');
ok((arB.match(/^## الأسئلة الشائعة$/gm) || []).length === 1, 'exactly one Arabic FAQ heading (was a variant plus a repeated one)');
const qa = half => { const s = half.split(/^## (?:Frequently Asked Questions|الأسئلة الشائعة)$/m)[1] || ''; return s.split(/\n\s*\n/).filter(b => /^> .+\n[^>\s]/.test(b.trim())).length; };
ok(qa(enB) === 3 && qa(arB) === 3, 'each FAQ has 3 items as "> question" + answer line (' + qa(enB) + ', ' + qa(arB) + ')');
ok(/> How often should I update my case studies\?\nAim to refresh/.test(enB), 'FAQ answer separated by a blank line was joined back to its question');
ok(!/آذار/.test(file) && /مارس/.test(arB), 'Levantine month name replaced with the Saudi one');
ok(!/This English sentence/.test(arB), 'English line removed from the Arabic half');
ok(/^> /.test(enB.trim()) && /^> /.test(arB.trim()), 'both halves open with the summary block');
ok(meta.dateAr === '١٩ نوفمبر ٢٠٢٦', 'dateAr uses the Saudi month name: ' + meta.dateAr);
ok(meta.isoDate === '2026-11-19' && meta.serviceNum === '08', 'isoDate and serviceNum');
let st = siteTest({ [SAMPLE_SLUG + '.md']: file }, 'happy', [LINKED_SLUG]);
ok(st.pass, 'the website\'s own tests/content.test.mjs (with its link rules) passes on the published file with its links' + (st.pass ? '' : '\n' + st.out));
const HAPPY_PLAN = r.nodes['Collect Existing Posts'][0].json;
ok(r.sheetUpdates.length === 1 && r.sheetUpdates[0].Status === 'used' && r.sheetUpdates[0]['Date Used'] === '2026-11-19', 'sheet row marked used with today');
ok(r.facebook && !/[—–]/.test(r.facebook) && /https:\/\/www\.wady\.cloud\/ar\/blog\/case-studies-your-secret-weapon-for-clients/.test(r.facebook), 'Facebook message: no long dashes, www link');
ok(r.trace.indexOf('Wait for Site Deploy') !== -1 && r.trace.indexOf('Wait for Site Deploy') < r.trace.indexOf('Post Blog to Facebook Page'), 'waits for the deploy before posting to Facebook');
ok(r.output && r.output.status === 'Success' && /removed an unsourced statistic/.test(r.output.autoFixes), 'Output Success lists the automatic fixes');
console.log('  auto fixes: ' + r.gates[0].autoFixes.join('; '));
const enPrompt = r.prompts.find(p => p.kind === 'en').prompt;
const arPrompt = r.prompts.find(p => p.kind === 'ar').prompt;
ok(/Case Studies: Your Secret Weapon for Clients/.test(enPrompt) && !/REJECTED/.test(enPrompt), 'English prompt has the topic and no rejection block on the first attempt');
ok(/Write it natively in Arabic/.test(arPrompt) && arPrompt.includes(r.nodes['Clean English Output'][0].json.enBody.slice(0, 80)), 'Arabic prompt is the native-writing brief and contains the English article');

// ===================================================================
section('(a) A clean article passes unchanged and is committed');
{
  const cleanFile = fs.readFileSync(path.join(OUT, 'sample-published.md'), 'utf8');
  const { meta: cm, body: cb } = parseFile(cleanFile);
  const [ce, ca] = cb.split('<!-- AR -->').map(x => x.trim());
  const cleanEn = ['SERVICE: digital-marketing', 'TITLE: ' + cm.title, 'EXCERPT: ' + cm.excerpt, 'DESCRIPTION: ' + cm.description, 'READTIME: 6', '===BODY===', ce].join('\n');
  const cleanAr = ['TITLE: ' + cm.titleAr, 'EXCERPT: ' + cm.excerptAr, 'DESCRIPTION: ' + cm.descriptionAr, 'READTIME: 6', '===BODY===', ca].join('\n');
  const rc = runPipeline(DRAFT, { rows: ROWS(), githubList: OTHER_SLUGS, answers: { en: [cleanEn], ar: [cleanAr] } });
  ok(rc.status === 'published' && rc.gates.length === 1, 'clean article published on the first attempt');
  ok(rc.gates[0].autoFixes.length === 0, 'no automatic fixes were needed (' + rc.gates[0].autoFixes.join('; ') + ')');
  ok(rc.pushes[0] && rc.pushes[0].fileContent.replace(/readTime(Ar)?: .*\n/g, '') === cleanFile.replace(/readTime(Ar)?: .*\n/g, ''), 'committed file is identical to the clean input (the gate is idempotent)');
  ok(rc.pushes[0] && rc.pushes[0].commit === 'feat(blog): add case-studies-your-secret-weapon-for-clients' && rc.pushes[0].branch === 'master', 'commit message and branch: ' + (rc.pushes[0] || {}).commit);
}

// ===================================================================
section('Internal links: valid ones are kept, every other link becomes plain text, nothing broken reaches GitHub');
{
  const gateCode = wf.nodes.find(n => n.name === 'Quality Gate').parameters.jsCode;
  const cleanFile = fs.readFileSync(path.join(OUT, 'sample-published.md'), 'utf8');
  const { meta: cm, body: cb } = parseFile(cleanFile);
  const [CE, CA] = cb.split('<!-- AR -->').map(x => x.trim());
  const EN_END = 'Let your successful projects do the talking for you.';
  const AR_END = 'دع مشاريعك الناجحة تتحدث عنك.';
  ok(CE.includes(EN_END) && CA.includes(AR_END), 'test setup: the closing sentences used to insert links exist');
  const addEn = (x, base = CE) => base.replace(EN_END, EN_END + ' ' + x);
  const addAr = (x, base = CA) => base.replace(AR_END, AR_END + ' ' + x);
  const gate = (enBody, arBody, plan = HAPPY_PLAN, fmExtra = {}) => runCode(gateCode, {
    input: [{ json: { frontmatter: { ...cm, ...fmExtra }, enBody, arBody, slug: SAMPLE_SLUG, topic: cm.title } }],
    nodes: { 'Collect Existing Posts': [{ json: plan }] }
  })[0].json;
  const halves = g => parseFile(g.fileContent).body.split('<!-- AR -->');
  const linkFixes = g => g.autoFixes.filter(f => /link/.test(f));

  // A valid /en/ link in a FAQ answer and a valid /ar/ link in a bullet: kept as written (3 per language).
  let g = gate(CE.replace('remains protected.', 'remains protected. You can also [ask us](/en/contact).'),
    CA.replace('- العروض: ادمج', '- العروض: اطلع على [الأسعار](/ar/pricing) ثم ادمج'));
  let [e, a] = halves(g);
  ok(g.qualityPassed && linkFixes(g).length === 0 && e.includes('remains protected. You can also [ask us](/en/contact).') && a.includes('اطلع على [الأسعار](/ar/pricing) ثم'),
    'links: valid /en/ link in a FAQ answer and valid /ar/ link in a bullet kept unchanged, 3 links per language, no link fixes (' + linkFixes(g).join('; ') + ')');

  g = gate(addEn('See [our portfolio](/en/portfolio) and [an old post](/en/blog/no-such-article).'), addAr('شاهد [أعمالنا](/ar/portfolio).'));
  [e, a] = halves(g);
  ok(g.qualityPassed && e.includes('See our portfolio and an old post.') && a.includes('شاهد أعمالنا.') && g.autoFixes.includes('removed a link to a page that does not exist'),
    'links: a link to a page or article that does not exist becomes its anchor text');

  g = gate(addEn('Compare [our prices](/ar/pricing).'), addAr('اطلع على [الأسعار](/en/pricing).'));
  [e, a] = halves(g);
  ok(g.qualityPassed && e.includes('Compare our prices.') && a.includes('اطلع على الأسعار.') && g.autoFixes.includes('removed a link to the other language'),
    'links: an /ar/ link in the English part and an /en/ link in the Arabic part become plain text');

  g = gate(addEn('Read [Google\'s guide](https://developers.google.com/search) or [this page](http://example.com/x).'), addAr('اقرأ [دليل Google](https://developers.google.com/search).'));
  [e, a] = halves(g);
  ok(g.qualityPassed && e.includes('Read Google\'s guide or this page.') && a.includes('اقرأ دليل Google.') && !/https?:/.test(g.fileContent) && g.autoFixes.includes('removed a link to another website'),
    'links: external https and http links become plain text');

  const selfPlan = { ...HAPPY_PLAN, linkTargets: HAPPY_PLAN.linkTargets.concat('/blog/' + SAMPLE_SLUG) };
  g = gate(addEn('Share [this guide](/en/blog/' + SAMPLE_SLUG + ').'), addAr('شارك [هذا الدليل](/ar/blog/' + SAMPLE_SLUG + ').'), selfPlan);
  [e, a] = halves(g);
  ok(g.qualityPassed && e.includes('Share this guide.') && a.includes('شارك هذا الدليل.') && g.autoFixes.includes('removed a link to the article itself'),
    'links: a link to the article itself becomes plain text (even if its address were in the list)');

  g = gate(CE.replace('## Crafting a Winning Case Study', '## Crafting a Winning [Case Study](/en/blog/' + LINKED_SLUG + ')')
      .replace('> How do I get a client to agree to a case study?', '> How do I get a client to agree to a [case study](/en/contact)?'),
    CA.replace('## صياغة دراسة حالة ناجحة', '## صياغة [دراسة حالة](/ar/contact) ناجحة')
      .replace('> كيف أقنع العميل بالموافقة على دراسة حالة؟', '> كيف أقنع العميل بالموافقة على [دراسة حالة](/ar/contact)؟'));
  [e, a] = halves(g);
  ok(g.qualityPassed && /^## Crafting a Winning Case Study$/m.test(e) && /^## صياغة دراسة حالة ناجحة$/m.test(a) && g.autoFixes.includes('removed a link in a heading'),
    'links: a link in a ## heading becomes plain text (both languages)');
  ok(/^> How do I get a client to agree to a case study\?$/m.test(e) && /^> كيف أقنع العميل بالموافقة على دراسة حالة؟$/m.test(a) && g.autoFixes.includes('removed a link in a FAQ question'),
    'links: a link in a FAQ question becomes plain text (both languages)');

  g = gate(CE.replace('> Case studies are powerful tools', '> Case studies are [powerful tools](/en/services/content-production)'), CA);
  [e] = halves(g);
  ok(g.qualityPassed && /^> Case studies are powerful tools/.test(e.trim()) && g.autoFixes.includes('removed a link in the summary block'), 'links: a link in the summary block becomes plain text');

  g = gate(addEn('See [our pricing](/en/pricing), then [contact us](/en/contact).'), addAr('اطلع على [الأسعار](/ar/pricing) ثم [تواصل معنا](/ar/contact).'));
  [e, a] = halves(g);
  ok(g.qualityPassed && linksIn(e).length === 3 && linksIn(a).length === 3 && e.includes('See [our pricing](/en/pricing), then contact us.') && a.includes('[الأسعار](/ar/pricing) ثم تواصل معنا.')
    && g.autoFixes.includes('removed a link beyond the first 3'), 'links: the 4th link in a language becomes plain text, the first 3 stay');

  g = gate(addEn('Plan your [digital marketing](/en/services/digital-marketing) early.'), CA);
  [e] = halves(g);
  ok(g.qualityPassed && linksIn(e).length === 2 && e.includes('Plan your digital marketing early.') && g.autoFixes.includes('removed a repeated link'), 'links: a second link to the same page becomes plain text');

  const failedPlan = runCode(wf.nodes.find(n => n.name === 'Collect Existing Posts').parameters.jsCode, {
    input: [{ json: {} }], nodes: { 'Find First Pending Topic': [{ json: { topic: 'Some new topic', colA: 'Topic', colB: 'Status' } }], 'Read Wady Topics': [] } })[0].json;
  g = gate(CE, CA, failedPlan);
  [e, a] = halves(g);
  ok(failedPlan.existingSlugs === null && !failedPlan.linkTargets.some(t => t.startsWith('/blog/')) && g.qualityPassed
    && e.includes('[digital marketing](/en/services/digital-marketing)') && !e.includes('](/en/blog/') && e.includes('much like customer reviews.'),
    'links: GitHub listing failed: static pages are still linked, article links become plain text');

  // Broken link syntax: each draft is fixed (and then passes the site test) or rejected; never pushed broken.
  const MALFORMED = [
    'See [our pricing](/en/pricing.', 'See [our pricing] (/en/pricing).', 'See [](/en/pricing).', 'See [ ](/en/pricing).',
    'See pricing](/en/pricing).', 'See [our [best] pricing](/en/pricing).', 'See [our pricing](/en/pricing (plans)).',
    'See [our pricing](/en/pricing/).', 'See [our pricing](/en/pricing#plans).', 'See [our pricing](/en/pricing?x=1).', 'See [our pricing](/EN/Pricing).',
    'See [our pricing](pricing).', 'See [our pricing]( /en/pricing ).', 'See ![a chart](/chart.png) here.', 'See ![a chart] here.',
    'See [our\npricing](/en/pricing).', 'See [[our pricing]](/en/pricing).', 'See [our pricing](/en/pricing)) and (more](/en/contact).',
    'See [our pricing](</en/pricing>).', 'See [our pricing](/en/pricing "Plans").'
  ];
  const files = {};
  let fixedCount = 0, rejected = 0, leftovers = [];
  MALFORMED.forEach((m, i) => {
    const arM = m.replace(/\/en\//g, '/ar/').replace('See', 'انظر').replace('our pricing', 'الأسعار');
    const gm = gate(addEn(m), addAr(arM));
    if (!gm.qualityPassed) { rejected++; return; }
    fixedCount++;
    files['malformed-' + i + '.md'] = gm.fileContent;
    const rest = parseFile(gm.fileContent).body.replace(LINK_RE, '');
    if (/\]\(|\]\s+\((\/|https?:)|!\[/.test(rest)) leftovers.push(m);
  });
  ok(leftovers.length === 0, 'links: ' + MALFORMED.length + ' kinds of broken link syntax: ' + fixedCount + ' fixed, ' + rejected + ' rejected, no link-shaped leftovers in a passed file ' + leftovers.join(' | '));
  st = siteTest(files, 'malformed', [LINKED_SLUG]);
  ok(st.pass && Object.keys(files).length > 0, 'links: every fixed broken-link draft passes the site test (' + Object.keys(files).length + ' files)' + (st.pass ? '' : '\n' + st.out.slice(0, 3000)));

  st = siteTest({ [SAMPLE_SLUG + '.md']: cleanFile.replace(EN_END, EN_END + ' See [our pricing] (/en/pricing).') }, 'raw-broken', [LINKED_SLUG]);
  ok(!st.pass && /malformed link/.test(st.out), 'links: control check: the site test does reject a broken link the gate has not fixed');

  g = gate(CE, CA, HAPPY_PLAN, { title: 'Case Studies: Read [More](/en/blog', excerpt: 'See [our pricing](/en/pricing) today.' });
  ok(!g.qualityPassed && /frontmatter title contains a link/.test(g.qualityReport) && /^excerpt: "See our pricing today\."$/m.test(g.fileContent),
    'links: a broken link left in the title is caught by the final check (not pushed); a clean link in the excerpt becomes plain text');

  // Whole run: the writer returns broken and invalid links; what reaches GitHub passes the site test.
  const messyEn = en({ body: EN_BODY.replace('like ' + EN_LINKS[0] + '.', 'like [digital marketing](/en/services/digital-marketing.')
    .replace('remains protected.', 'remains protected. See [our prices](/ar/pricing), [Google](https://google.com) and [more] (/en/contact).') });
  const messyAr = ar({ body: AR_BODY.replace('مثل ' + AR_LINKS[0] + '.', 'مثل [التسويق الرقمي](/en/services/digital-marketing).') });
  const rm = runPipeline(DRAFT, { rows: ROWS(), githubList: OTHER_SLUGS, answers: { en: [messyEn], ar: [messyAr] } });
  const pushed = (rm.pushes[0] || {}).fileContent || '';
  st = rm.status === 'published' ? siteTest({ [SAMPLE_SLUG + '.md']: pushed }, 'messy', [LINKED_SLUG]) : { pass: true };
  ok(st.pass && (rm.status !== 'published' || linksIn(pushed).every(l => /\]\(\/(en|ar)\/(services\/digital-marketing|blog\/leverage-reviews-to-boost-online-sales|contact)\)$/.test(l))),
    'links: a run with broken and invalid links pushes only a file that passes the site test (' + rm.status + ', links kept: ' + linksIn(pushed).join(' ') + ')' + (st.pass ? '' : '\n' + st.out.slice(0, 2000)));
}

section('Writer prompts: the list of valid addresses');
{
  const ADDR = /(?<![\w/.])\/(?:en|ar)(?:\/[a-z0-9-]+)+/g;
  const inPrompt = p => new Set(p.match(ADDR) || []);
  const expect = lang => HAPPY_PLAN.linkTargets.map(t => '/' + lang + t);
  const pe = inPrompt(enPrompt), pa = inPrompt(arPrompt);
  ok(HAPPY_PLAN.linkTargets.length === 13 + OTHER_SLUGS.length, 'the list has the 13 site pages and every other article (' + HAPPY_PLAN.linkTargets.length + ')');
  ok(expect('en').every(x => pe.has(x)) && [...pe].every(x => expect('en').includes(x)),
    'English prompt lists every valid /en/ address and no other address (' + pe.size + ') ' + [...pe].filter(x => !expect('en').includes(x)).join(' '));
  ok(expect('ar').every(x => pa.has(x)) && [...pa].every(x => expect('ar').includes(x)),
    'Arabic prompt lists every valid /ar/ address and no other address, the English brief has no /en/ links (' + pa.size + ') ' + [...pa].filter(x => !expect('ar').includes(x)).join(' '));
  ok(/2 to 3 internal links/.test(enPrompt) && /2 to 3 internal links/.test(arPrompt) && /never in a FAQ question/i.test(enPrompt) && /summary block/.test(arPrompt), 'both prompts give the link rules (2 to 3 links, not in headings, FAQ questions or the summary)');
  ok(!arPrompt.includes('](/en/') && arPrompt.includes('much like customer reviews.'), 'the Arabic prompt shows the English links as their words only');
  const rf = runPipeline(DRAFT, { rows: ROWS('A brand new topic about loyalty cards'), githubList: 'error', answers: { en: [en()], ar: [ar()] } });
  const pf = rf.prompts.find(p => p.kind === 'en').prompt;
  const staticEn = HAPPY_PLAN.linkTargets.filter(t => !t.startsWith('/blog/')).map(t => '/en' + t);
  ok(staticEn.every(x => pf.includes(x + '\n')) && ![...inPrompt(pf)].some(x => x.startsWith('/en/blog/')), 'GitHub listing failed: the prompt offers only the ' + staticEn.length + ' site pages, no article links');
  ok(rf.status === 'published' && !rf.pushes[0].fileContent.includes('](/en/blog/') && !rf.pushes[0].fileContent.includes('](/ar/blog/'), 'GitHub listing failed: the article is still published, with its article links as plain text');
}

// ===================================================================
section('Facebook failure never fails the run');
r = runPipeline(DRAFT, { rows: ROWS(), githubList: OTHER_SLUGS, answers: { en: [en()], ar: [ar()] }, facebookError: true });
ok(r.status === 'published' && /FAILED/.test(r.output.facebook), 'published, Output Success says the Facebook post failed');

// ===================================================================
section('(d) Duplicate topics are not written; the run moves on');
r = runPipeline(DRAFT, { rows: ROWS(), githubList: ALL_SLUGS, answers: { en: [en({ title: 'Choosing Colours for a Saudi Restaurant Brand' })], ar: [ar({ title: 'اختيار ألوان مطعم سعودي' })] } });
ok(/^duplicate: article case-studies-your-secret-weapon-for-clients/.test(r.rows[1].json.Status), 'topic repeating an existing article marked: ' + r.rows[1].json.Status);
ok(r.status === 'published' && r.rows[2].json.Status === 'used', 'the next pending topic was written in the same run');
ok(r.pushes[0] && r.pushes[0].filePath === 'src/content/blog/choosing-colours-for-a-saudi-restaurant-brand.md', 'its file: ' + (r.pushes[0] || {}).filePath);
r = runPipeline(DRAFT, { rows: [
  { row_number: 2, Topic: 'How to choose a domain name for your business', Status: 'used', 'Date Used': '2026-11-10' },
  { row_number: 3, Topic: 'Choosing a domain name for a business', Status: 'pending', 'Date Used': '' }
], githubList: 'error', answers: { en: [en()], ar: [ar()] } });
ok(/^duplicate: sheet topic/.test(r.rows[1].json.Status) && r.status === 'nothing left', 'repeat of a topic already used in the sheet caught even when the GitHub listing fails: ' + r.rows[1].json.Status);

// ===================================================================
section('(c) A draft that cannot be fixed is rewritten, then skipped, and the run moves on (no person needed)');
const shortEn = en({ body: '> Too short.\n\nNot enough text here.' });
r = runPipeline(DRAFT, { rows: ROWS(), githubList: OTHER_SLUGS, answers: { en: [shortEn, shortEn, shortEn, en({ title: 'Choosing Colours for a Saudi Restaurant Brand' })], ar: [ar()] } });
ok(r.gates.filter(g => g.topic.startsWith('Case')).length === 3, '3 attempts for the broken topic');
ok(/^skipped: /.test(r.rows[1].json.Status) && /English part has only/.test(r.rows[1].json.Status), 'row marked skipped with the reasons: ' + r.rows[1].json.Status.slice(0, 90));
const rewritePrompt = r.prompts.filter(p => p.kind === 'en')[1].prompt;
ok(/YOUR PREVIOUS DRAFT WAS REJECTED/.test(rewritePrompt) && /English part has only/.test(rewritePrompt), 'the rewrite prompt carries the exact problems');
ok(r.status === 'published' && r.rows[2].json.Status === 'used', 'the next pending topic is published in the same run');
ok(r.sheetUpdates.length === 2, 'skipped row is not counted as published by the cadence gate (only one "used")');

section('Only the Arabic half is broken: only the Arabic step is asked again');
r = runPipeline(DRAFT, { rows: ROWS(), githubList: OTHER_SLUGS, answers: { en: [en()], ar: [ar({ body: 'نص قصير جدا.' }), ar()] } });
ok(r.status === 'published' && r.prompts.filter(p => p.kind === 'en').length === 1 && r.prompts.filter(p => p.kind === 'ar').length === 2, 'one English call, two Arabic calls, then published');
ok(/THE PREVIOUS VERSION WAS REJECTED/.test(r.prompts.filter(p => p.kind === 'ar')[1].prompt), 'the Arabic rewrite prompt carries the problems');

section('Every pending topic fails: each is skipped, at most 3 topics per run, no red run');
r = runPipeline(DRAFT, { rows: [
  ...[1, 2, 3, 4].map(i => ({ row_number: i + 1, Topic: 'Unique topic number ' + ['alpha', 'bravo', 'charlie', 'delta'][i - 1] + ' about packaging design', Status: 'pending', 'Date Used': '' }))
], githubList: OTHER_SLUGS, answers: { en: [shortEn], ar: [ar()] } });
ok(r.status === 'nothing left' && r.rows.filter(x => /^skipped/.test(x.json.Status)).length === 3 && r.rows[3].json.Status === 'pending', '3 skipped, the 4th waits for the next run');

section('Address collisions and cadence');
r = runPipeline(DRAFT, { rows: ROWS('A brand new topic about loyalty cards'), githubList: OTHER_SLUGS.concat([SAMPLE_SLUG]), answers: { en: [en()], ar: [ar()] } });
ok(r.status === 'published' && r.pushes[0].filePath === 'src/content/blog/a-brand-new-topic-about-loyalty-cards.md', 'title address taken: the topic address is used instead (' + (r.pushes[0] || {}).filePath + ')');
r = runPipeline(DRAFT, { rows: [{ row_number: 2, Topic: 'Old', Status: 'used', 'Date Used': '2026-11-18' }, { row_number: 3, Topic: 'New topic', Status: 'pending', 'Date Used': '' }], githubList: OTHER_SLUGS, answers: { en: [en()], ar: [ar()] } });
ok(r.status === 'not due', 'published yesterday: nothing runs today');

// ===================================================================
section('Slugs');
const asm = wf.nodes.find(n => n.name === 'Assemble Blog File').parameters.jsCode;
const slugFor = (title, topic = 'x') => runCode(asm, { input: [{ json: { enTitle: title, topic, enBody: 'a', arBody: 'b', service: 'brand-identity' } }], nodes: { 'Collect Existing Posts': [{ json: { existingSlugs: [] } }] } })[0].json.slug;
ok(slugFor("Your Brand's Voice: Consistency Across All Channels") === 'your-brands-voice-consistency-across-all-channels', 'apostrophe dropped, not "brand-s": ' + slugFor("Your Brand's Voice: Consistency Across All Channels"));
const long = slugFor('Why Every Saudi Restaurant Needs a Clear Brand Identity Before Opening the Doors to the Public');
ok(long.length <= 60 && !/-(the|to|a|of|and)$/.test(long), 'long title cut on a whole word without a dangling small word: ' + long);

// ===================================================================
section('Stress: every published article run through the Quality Gate (as if Gemini had written it)');
const gateCode = wf.nodes.find(n => n.name === 'Quality Gate').parameters.jsCode;
const stats = { pass: 0, fail: 0, reasons: {}, fixes: {} };
const outFiles = {};
for (const slug of ALL_SLUGS) {
  const { meta: m, body: b } = parseFile(fs.readFileSync(path.join(BLOG, slug + '.md'), 'utf8'));
  const [e, a] = b.split('<!-- AR -->');
  const fmIn = { title: m.title, titleAr: m.titleAr, excerpt: m.excerpt, excerptAr: m.excerptAr, description: m.description, descriptionAr: m.descriptionAr,
    num: m.num, numAr: m.numAr, kicker: m.kicker, kickerAr: m.kickerAr, date: m.date, dateAr: m.dateAr, isoDate: m.isoDate, readTime: m.readTime, readTimeAr: m.readTimeAr, serviceNum: m.serviceNum };
  const g = runCode(gateCode, { input: [{ json: { frontmatter: fmIn, enBody: e, arBody: a, slug, topic: m.title } }], nodes: { 'Collect Existing Posts': [{ json: { existingSlugs: ALL_SLUGS.filter(s => s !== slug) } }] } })[0].json;
  outFiles[slug + '.md'] = g.fileContent;
  if (g.qualityPassed) stats.pass++; else stats.fail++;
  for (const i of g.qualityIssues) { const k = i.replace(/: ".*$/, '').replace(/\d+/g, 'N'); stats.reasons[k] = (stats.reasons[k] || 0) + 1; }
  for (const f of g.autoFixes) stats.fixes[f] = (stats.fixes[f] || 0) + 1;
}
console.log('  passed ' + stats.pass + ' / ' + ALL_SLUGS.length + ' existing articles; failures by reason:');
for (const [k, v] of Object.entries(stats.reasons).sort((x, y) => y[1] - x[1])) console.log('    ' + v + '  ' + k);
console.log('  auto fixes applied:');
for (const [k, v] of Object.entries(stats.fixes).sort((x, y) => y[1] - x[1])) console.log('    ' + v + '  ' + k);
st = siteTest(outFiles, 'all');
ok(st.pass, 'the website test passes on all ' + ALL_SLUGS.length + ' articles after the gate\'s fixes (even the ones the gate would send back)' + (st.pass ? '' : '\n' + st.out.slice(0, 3000)));
const allText = Object.values(outFiles).join('\n');
ok(!/[—–]/.test(allText), 'no long dashes left in any fixed article');

console.log('\n' + count + ' checks, ' + (failures ? failures + ' FAILED' : 'ALL PASSED'));
process.exit(failures ? 1 : 0);
