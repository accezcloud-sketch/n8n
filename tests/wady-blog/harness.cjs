// Minimal stand-in for the n8n runtime: runs Code-node JavaScript and {{ }}
// expressions of the workflow JSON against fake node outputs. No network, no n8n.
// Walks the workflow by its own connections; Gemini, GitHub, Sheets and Facebook are mocked.
const fs = require('fs');

const NOW = new Date(Date.UTC(2026, 10, 19, 15, 0, 0)); // 2026-11-19 18:00 Asia/Riyadh
const pad = n => String(n).padStart(2, '0');
const $now = {
  toFormat(fmt) {
    const d = new Date(NOW.getTime() + 3 * 3600 * 1000);
    return fmt.replace('yyyy', d.getUTCFullYear()).replace('MM', pad(d.getUTCMonth() + 1)).replace('dd', pad(d.getUTCDate()))
      .replace('HH', pad(d.getUTCHours())).replace('mm', pad(d.getUTCMinutes())).replace('ss', pad(d.getUTCSeconds()));
  }
};
const DateTime = { now: () => $now };

function dollar(nodes) {
  return name => {
    if (!(name in nodes)) throw new Error('Referenced node "' + name + '" has not run');
    const items = nodes[name];
    return { first: () => items[0], last: () => items[items.length - 1], all: () => items, item: items[0], isExecuted: true };
  };
}
function runCode(jsCode, { input = [], nodes = {}, runIndex = 0 } = {}) {
  const $input = { all: () => input, first: () => input[0], last: () => input[input.length - 1], item: input[0] };
  const fn = new Function('$input', '$', '$now', 'DateTime', 'items', '$runIndex', 'return (function () {\n' + jsCode + '\n})();');
  const out = fn($input, dollar(nodes), $now, DateTime, input, runIndex);
  if (!Array.isArray(out)) throw new Error('Code node must return an array');
  for (const item of out) if (!item || typeof item.json !== 'object') throw new Error('Code node item without json');
  return JSON.parse(JSON.stringify(out));
}
function evalExpr(value, { json = {}, nodes = {} } = {}) {
  if (typeof value !== 'string' || !value.startsWith('=')) return value;
  const tpl = value.slice(1);
  const $ = dollar(nodes);
  const f = src => new Function('$json', '$', '$now', 'return (' + src + ');')(json, $, $now);
  if (/^\{\{[\s\S]*\}\}$/.test(tpl.trim()) && (tpl.match(/\{\{/g) || []).length === 1) return f(tpl.trim().slice(2, -2));
  return tpl.replace(/\{\{([\s\S]*?)\}\}/g, (m, src) => { const v = f(src); return typeof v === 'object' ? JSON.stringify(v) : String(v); });
}

function next(wf, from, out = 0) {
  const c = wf.connections[from];
  return ((c && c.main && c.main[out]) || []).map(x => x.node);
}
function only(wf, from, out = 0) {
  const n = next(wf, from, out);
  if (n.length !== 1) throw new Error(from + ' output ' + out + ' should have exactly one target, has ' + JSON.stringify(n));
  return n[0];
}

/**
 * opts: rows (sheet rows), githubList (array of slugs | 'error'),
 *       answers: { en: [..], ar: [..] } Gemini texts in call order (the last one repeats)
 */
function runPipeline(file, opts) {
  const wf = JSON.parse(fs.readFileSync(file, 'utf8'));
  const node = name => { const n = wf.nodes.find(x => x.name === name); if (!n) throw new Error('no node ' + name); return n; };
  const nodes = {};
  const runs = {};
  const trace = [];
  const set = (name, items) => { node(name); nodes[name] = JSON.parse(JSON.stringify(items)); runs[name] = (runs[name] || 0) + 1; trace.push(name); return nodes[name]; };
  const exec = (name, input) => set(name, runCode(node(name).parameters.jsCode, { input, nodes, runIndex: runs[name] || 0 }));
  const ifOut = (name, json) => {
    const cond = node(name).parameters.conditions.conditions[0];
    const v = evalExpr(cond.leftValue, { json, nodes });
    if (typeof v !== 'boolean') throw new Error(name + ': condition is not a boolean: ' + v);
    set(name, [{ json }]);
    return v ? 0 : 1;
  };
  const rows = opts.rows.map(r => ({ json: { ...r } }));
  const applySheet = upd => {
    const row = rows.find(r => r.json.Topic === upd.Topic);
    if (!row) throw new Error('sheet update matched no row: ' + upd.Topic);
    Object.assign(row.json, upd);
    result.sheetUpdates.push(upd);
  };
  const ans = { en: 0, ar: 0 };
  const gemini = (kind, prompt) => {
    result.prompts.push({ kind, prompt });
    const list = opts.answers[kind];
    const a = list[Math.min(ans[kind]++, list.length - 1)];
    return typeof a === 'function' ? a(prompt) : a;
  };
  const result = { trace, nodes, prompts: [], sheetUpdates: [], pushes: [], gates: [], rows, status: null, facebook: null, output: null };

  const trigger = wf.nodes.find(n => n.type === 'n8n-nodes-base.scheduleTrigger').name;
  if (only(wf, trigger) !== 'Read Wady Topics') throw new Error('trigger should lead to Read Wady Topics');
  for (let pass = 0; pass < 10; pass++) {
    set('Read Wady Topics', rows);
    const due = exec(only(wf, 'Read Wady Topics'), nodes['Read Wady Topics']);
    if (!due.length) { result.status = 'not due'; return result; }
    const found = exec(only(wf, 'Skip Unless Due'), due);
    if (!found.length) { result.status = result.status || 'nothing left'; return result; }
    const listName = only(wf, 'Find First Pending Topic');
    set(listName, opts.githubList === 'error' ? [{ json: {} }] : opts.githubList.map(s => ({ json: { name: s + '.md', type: 'file' } })));
    const plan = exec(only(wf, listName), nodes[listName]);
    const dupIf = only(wf, 'Collect Existing Posts');
    if (ifOut(dupIf, plan[0].json) === 0) {
      const prep = exec(only(wf, dupIf, 0), plan);
      applySheet(prep[0].json);
      const mark = only(wf, 'Prepare Duplicate Sheet Update');
      set(mark, prep);
      if (only(wf, mark) !== 'Read Wady Topics') throw new Error('duplicate branch should loop to the sheet');
      continue;
    }
    let target = only(wf, dupIf, 1); // Generate English Blog
    let input = plan;
    let skipped = false;
    for (let attempt = 0; attempt < 10 && !skipped; attempt++) {
      if (target === 'Generate English Blog') {
        const p = evalExpr(node('Generate English Blog').parameters.text, { json: input[0].json, nodes });
        set('Generate English Blog', [{ json: { text: gemini('en', p) } }]);
        input = exec(only(wf, 'Generate English Blog'), nodes['Generate English Blog']);
        target = only(wf, 'Clean English Output');
      }
      if (target !== 'Generate Arabic Article') throw new Error('unexpected target ' + target);
      const pAr = evalExpr(node('Generate Arabic Article').parameters.text, { json: input[0].json, nodes });
      set('Generate Arabic Article', [{ json: { text: gemini('ar', pAr) } }]);
      const ar = exec(only(wf, 'Generate Arabic Article'), nodes['Generate Arabic Article']);
      const asm = exec(only(wf, 'Clean Arabic Output'), ar);
      const gate = exec(only(wf, 'Assemble Blog File'), asm);
      result.gates.push(gate[0].json);
      const qIf = only(wf, 'Quality Gate');
      if (ifOut(qIf, gate[0].json) === 0) {
        const push = only(wf, qIf, 0);
        const pn = node(push);
        const filePath = evalExpr(pn.parameters.filePath, { json: gate[0].json, nodes });
        const fileContent = evalExpr(pn.parameters.fileContent, { json: gate[0].json, nodes });
        const commit = evalExpr(pn.parameters.commitMessage, { json: gate[0].json, nodes });
        result.pushes.push({ filePath, fileContent, commit, branch: pn.parameters.additionalParameters.branch.branch });
        set(push, [{ json: { content: { path: filePath } } }]);
        const upd = exec(only(wf, push), nodes[push]);
        applySheet(upd[0].json);
        const mark = only(wf, 'Prepare Sheet Update');
        set(mark, upd);
        const wait = only(wf, mark);
        set(wait, upd);
        const fbMsg = only(wf, wait);
        const msg = evalExpr(node(fbMsg).parameters.assignments.assignments[0].value, { json: {}, nodes });
        set(fbMsg, [{ json: { facebookMessage: msg } }]);
        result.facebook = msg;
        const post = only(wf, fbMsg);
        set(post, [{ json: opts.facebookError ? { error: { message: 'token expired' } } : { id: '1_2' } }]);
        const out = only(wf, post);
        result.output = Object.fromEntries(node(out).parameters.assignments.assignments.map(a => [a.name, evalExpr(a.value, { json: {}, nodes })]));
        result.status = 'published';
        return result;
      }
      const decide = exec(only(wf, qIf, 1), gate);
      const rIf = only(wf, 'Decide Retry');
      if (ifOut(rIf, decide[0].json) === 0) {
        const aIf = only(wf, rIf, 0);
        target = only(wf, aIf, ifOut(aIf, decide[0].json));
        input = decide;
      } else {
        const prep = exec(only(wf, rIf, 1), decide);
        applySheet(prep[0].json);
        const mark = only(wf, 'Prepare Skipped Sheet Update');
        set(mark, prep);
        if (only(wf, mark) !== 'Read Wady Topics') throw new Error('skip branch should loop to the sheet');
        skipped = true;
      }
    }
  }
  throw new Error('more than 10 passes');
}

module.exports = { runCode, evalExpr, runPipeline, $now };
