"""Builds workflows/wady-blog-auto-deploy.json from the version before the 2026-11 rework (wady-blog-auto-deploy.before.json, read only)
plus the code and prompt files in this folder. Run: python3 -I build.py"""
import copy
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ORIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wady-blog-auto-deploy.before.json')
OUT = os.path.join(HERE, '..', '..', 'workflows', 'wady-blog-auto-deploy.json')

def read(rel):
    with open(os.path.join(HERE, rel), encoding='utf8') as f:
        return f.read().rstrip('\n') + '\n'

with open(ORIG, encoding='utf8') as f:
    wf = json.load(f)
orig_keys = list(wf.keys())
nodes = {n['name']: n for n in wf['nodes']}

GITHUB_CRED = copy.deepcopy(nodes['Push Blog to GitHub']['credentials'])
SHEETS_CRED = copy.deepcopy(nodes['Mark Topic as Used']['credentials'])
SHEET_DOC = copy.deepcopy(nodes['Mark Topic as Used']['parameters']['documentId'])
SHEET_TAB = copy.deepcopy(nodes['Mark Topic as Used']['parameters']['sheetName'])
RETRY = {'retryOnFail': True, 'maxTries': 3, 'waitBetweenTries': 5000}

def code_node(name, nid, pos, rel, **extra):
    n = {'parameters': {'jsCode': read(rel)}, 'id': nid, 'name': name,
         'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'position': pos}
    n.update(extra)
    return n

def if_node(name, nid, pos, field, cid):
    return {'parameters': {'conditions': {
        'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'strict', 'version': 2},
        'conditions': [{'id': cid, 'leftValue': '={{ $json.' + field + ' }}', 'rightValue': True,
                        'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}],
        'combinator': 'and'}, 'options': {}},
        'id': nid, 'name': name, 'type': 'n8n-nodes-base.if', 'typeVersion': 2.2, 'position': pos}

def sheet_update(name, nid, pos):
    return {'parameters': {'operation': 'update', 'documentId': copy.deepcopy(SHEET_DOC),
                           'sheetName': copy.deepcopy(SHEET_TAB),
                           'columns': {'mappingMode': 'autoMapInputData',
                                       'matchingColumns': ["={{ $('Find First Pending Topic').first().json.colA }}"],
                                       'value': {}},
                           'options': {'handlingExtraData': 'ignoreIt'}},
            'id': nid, 'name': name, 'type': 'n8n-nodes-base.googleSheets', 'typeVersion': 4.7,
            'position': pos, 'credentials': copy.deepcopy(SHEETS_CRED), **RETRY}

def sticky(name, nid, pos, w, h, content):
    return {'parameters': {'content': content, 'height': h, 'width': w}, 'id': nid, 'name': name,
            'type': 'n8n-nodes-base.stickyNote', 'typeVersion': 1, 'position': pos}

Y = 400
# ---------- existing nodes, updated ----------
nodes['Schedule Daily at 18:00']['position'] = [0, Y]
n = nodes['Read Wady Topics']; n['position'] = [220, Y]; n['waitBetweenTries'] = 5000
nodes['Skip Unless Due']['position'] = [440, Y]
n = nodes['Find First Pending Topic']; n['position'] = [660, Y]; n['parameters']['jsCode'] = read('nodes/find-pending.js')

n = nodes['Generate English Blog']; n['position'] = [1540, Y]; n['parameters']['text'] = read('prompts/en.txt').rstrip('\n'); n['waitBetweenTries'] = 5000
nodes['Gemini Model EN']['position'] = [1540, Y + 220]
n = nodes['Clean English Output']; n['position'] = [1760, Y]; n['parameters']['jsCode'] = read('nodes/clean-en.js')

n = nodes['Generate Arabic Translation']; n['name'] = 'Generate Arabic Article'; n['position'] = [1980, Y]
n['parameters']['text'] = read('prompts/ar.txt').rstrip('\n'); n['waitBetweenTries'] = 5000
nodes['Gemini Model AR']['position'] = [1980, Y + 220]
n = nodes['Clean Arabic Output']; n['position'] = [2200, Y]; n['parameters']['jsCode'] = read('nodes/clean-ar.js')
n = nodes['Assemble Blog File']; n['position'] = [2420, Y]; n['parameters']['jsCode'] = read('nodes/assemble.js')

n = nodes['Push Blog to GitHub']; n['position'] = [3080, Y]; n['waitBetweenTries'] = 5000
n = nodes['Prepare Sheet Update']; n['position'] = [3300, Y]; n['parameters']['jsCode'] = read('nodes/prepare-update.js')
n = nodes['Mark Topic as Used']; n['position'] = [3520, Y]; n['waitBetweenTries'] = 5000
n['parameters']['columns']['matchingColumns'] = ["={{ $('Find First Pending Topic').first().json.colA }}"]

n = nodes['Build Facebook Message']; n['position'] = [3960, Y]
n['parameters']['assignments']['assignments'][0]['value'] = (
    "={{ '🚀 مقال جديد من Wady Cloud\\n\\n' + $('Quality Gate').first().json.arTitle + '\\n\\n' + "
    "$('Quality Gate').first().json.arExcerpt + '\\n\\n📖 اقرأ المقال: https://www.wady.cloud/ar/blog/' + "
    "$('Quality Gate').first().json.slug + '\\n\\n🚀 New from Wady Cloud: ' + $('Quality Gate').first().json.enTitle + "
    "'\\n' + $('Quality Gate').first().json.enExcerpt + '\\n📖 Read: https://www.wady.cloud/en/blog/' + "
    "$('Quality Gate').first().json.slug + '\\n\\n#WadyCloud #السعودية #الرياض #تصميم_مواقع #تسويق_رقمي' }}")
n = nodes['Post Blog to Facebook Page']; n['position'] = [4180, Y]; n['waitBetweenTries'] = 5000

n = nodes['Output Success']; n['position'] = [4400, Y]
QG = "$('Quality Gate').first().json"
n['parameters']['assignments']['assignments'] = [
    {'id': 's1', 'name': 'status', 'value': 'Success', 'type': 'string'},
    {'id': 's2', 'name': 'topic', 'value': '={{ ' + QG + '.topic }}', 'type': 'string'},
    {'id': 's3', 'name': 'service', 'value': '={{ ' + QG + '.service }}', 'type': 'string'},
    {'id': 's4', 'name': 'githubFileUrl', 'value': "={{ 'https://github.com/accezcloud-sketch/cloudvalley/blob/master/src/content/blog/' + " + QG + ".slug + '.md' }}", 'type': 'string'},
    {'id': 's5', 'name': 'liveUrlEn', 'value': "={{ 'https://www.wady.cloud/en/blog/' + " + QG + '.slug }}', 'type': 'string'},
    {'id': 's6', 'name': 'liveUrlAr', 'value': "={{ 'https://www.wady.cloud/ar/blog/' + " + QG + '.slug }}', 'type': 'string'},
    {'id': 's7', 'name': 'sheetUpdated', 'value': 'true', 'type': 'string'},
    {'id': 's8', 'name': 'writingAttempt', 'value': '={{ ' + QG + '.attempt }}', 'type': 'number'},
    {'id': 's9', 'name': 'autoFixes', 'value': "={{ (" + QG + ".autoFixes || []).join('; ') || 'none' }}", 'type': 'string'},
    {'id': 's10', 'name': 'facebook', 'value': "={{ $('Post Blog to Facebook Page').first().json.error ? 'Facebook post FAILED: ' + JSON.stringify($('Post Blog to Facebook Page').first().json.error) : 'Facebook post published' }}", 'type': 'string'},
]
n['onError'] = 'continueRegularOutput'

# ---------- new nodes ----------
new = [
    {'parameters': {'resource': 'file', 'operation': 'list',
                    'owner': copy.deepcopy(nodes['Push Blog to GitHub']['parameters']['owner']),
                    'repository': copy.deepcopy(nodes['Push Blog to GitHub']['parameters']['repository']),
                    'filePath': 'src/content/blog'},
     'id': 'list-posts', 'name': 'List Existing Blog Posts', 'type': 'n8n-nodes-base.github', 'typeVersion': 1.1,
     'position': [880, Y], 'credentials': copy.deepcopy(GITHUB_CRED), **RETRY,
     'alwaysOutputData': True, 'onError': 'continueRegularOutput'},
    code_node('Collect Existing Posts', 'collect-posts', [1100, Y], 'nodes/collect-existing.js'),
    if_node('If Duplicate Topic', 'if-duplicate', [1320, Y], 'isDuplicate', 'cond-is-duplicate'),
    code_node('Prepare Duplicate Sheet Update', 'prepare-duplicate', [1320, 1180], 'nodes/prepare-duplicate.js'),
    sheet_update('Mark Topic as Duplicate in Sheet', 'mark-duplicate', [1540, 1180]),
    code_node('Quality Gate', 'quality-gate', [2640, Y], 'nodes/quality-gate.js'),
    if_node('If Quality Passed', 'if-quality', [2860, Y], 'qualityPassed', 'cond-quality-passed'),
    code_node('Decide Retry', 'decide-retry', [2860, 720], 'nodes/decide-retry.js'),
    if_node('Retry Writing?', 'if-retry', [3080, 720], 'retry', 'cond-retry'),
    if_node('Arabic Only?', 'if-arabic-only', [3300, 640], 'arabicOnly', 'cond-arabic-only'),
    code_node('Prepare Skipped Sheet Update', 'prepare-skipped', [3300, 900], 'nodes/prepare-skipped.js'),
    sheet_update('Mark Topic as Skipped in Sheet', 'mark-skipped', [3520, 900]),
    {'parameters': {'resume': 'timeInterval', 'amount': 5, 'unit': 'minutes'},
     'id': 'wait-deploy', 'name': 'Wait for Site Deploy', 'type': 'n8n-nodes-base.wait', 'typeVersion': 1.1,
     'position': [3740, Y], 'webhookId': 'b3f1c9a2-6d4e-4f7a-9c1b-2e8d5a7f0c41'},
]

# ---------- sticky notes (replaced) ----------
wf['nodes'] = [x for x in wf['nodes'] if x['type'] != 'n8n-nodes-base.stickyNote']
stickies = [
    sticky('Sticky 1', 'sticky-1', [-60, 60], 640, 300,
           '## 1-3. Schedule & cadence gate\nThe trigger fires **every day** at 18:00 (Asia/Riyadh, also set in the workflow settings). **Skip Unless Due** publishes only when the last `used` row in column C is 2 or more days old, so a failed run is retried **tomorrow** instead of losing two days.\n\nRows marked `skipped` or `duplicate` do not count as published.'),
    sticky('Sticky 2', 'sticky-2', [620, 60], 880, 300,
           '## 4-6. Topic and duplicate check\nFirst row whose column B is `pending` (A = topic, B = status, C = date). The run comes back here after a skipped or duplicate topic: **at most 3 topics per run**.\n\n**List Existing Blog Posts** reads `src/content/blog` on GitHub. A topic that repeats an existing article, or a topic already marked `used` in the sheet, is **not written**: its row becomes `duplicate: <what it repeats>` (bottom branch) and the next pending topic is tried. If the listing fails, only the sheet check runs.\n\nThe pages articles may link to are the `STATIC_LINK_TARGETS` list at the top of **Collect Existing Posts** (plus every existing article): add a new site page there.'),
    sticky('Sticky 3', 'sticky-3', [1520, 60], 900, 300,
           '## 7-10. Writing (two Gemini calls)\n**English** first, with the site rules in the prompt (only `##`, `- `, `> `, paragraphs; no dashes; no statistics; FAQ as `> question` + answer line; description of 155 characters or fewer).\nThen the **Arabic article written natively** from the English brief (not a sentence by sentence translation), with Saudi month names and the exact heading `## الأسئلة الشائعة`.\nEach prompt lists the site addresses it may link to (2 to 3 internal links per language, from **Collect Existing Posts**).\nOn a rewrite, both prompts receive the Quality Gate problems. 3 tries each on Gemini errors.'),
    sticky('Sticky 4', 'sticky-4', [2400, 60], 640, 300,
           '## 11-13. Assemble + Quality Gate\n**Assemble** builds the frontmatter and the address (slug from the English title, apostrophes dropped, cut on a whole word; if taken, from the topic).\n**Quality Gate** first fixes what code can fix (dashes, `>>`, `===`, bold, links that are not valid internal links (up to 3 valid ones per language are kept), images, tables, numbered lists, `###`, FAQ format, repeated FAQ headings, a pasted-twice article, unsourced statistics, Levantine month names, description length, spacing), then checks the file against `tests/content.test.mjs` and the owner rules. Nothing is pushed unless every check passes.'),
    sticky('Sticky 5', 'sticky-5', [2840, 560], 900, 520,
           '## Failed checks: rewrite, then skip (no person needed)\n**Decide Retry**: attempts 1 and 2 send the exact problems back to Gemini (only the Arabic step reruns when only the Arabic half is wrong). After attempt 3 the row is marked `skipped: <reasons>` and the run goes back to the sheet for the next pending topic.\n\nNothing waits for approval. To try a skipped topic again, set its row back to `pending`.'),
    sticky('Sticky 6', 'sticky-6', [3060, 60], 640, 300,
           '## 14-16. Push and mark used\n`cloudvalley` -> `src/content/blog/<slug>.md` on `master` (this deploys the site). `stopWorkflow` on error, so the topic stays `pending` and the run turns red (and is logged, see the failure log).\nThe row is marked `used` with today\'s date right after the push.'),
    sticky('Sticky FB', 'sticky-fb', [3720, 60], 860, 300,
           '## 17-20. Wait, announce, report\nWaits 5 minutes so the article is live before Facebook fetches the link preview, then posts the bilingual message (no long dashes, `www.wady.cloud` links).\n`continueRegularOutput` on the Facebook step: a Facebook failure never fails the run; **Output Success** reports it, with the writing attempt and the list of automatic fixes.'),
    sticky('Sticky Dup', 'sticky-dup', [1300, 1060], 460, 260,
           '## Duplicate topic\nNothing was written. The row is marked `duplicate: <existing article or sheet topic>` and the run moves on. Reword the topic and set it back to `pending` to write it anyway.'),
]
old_err = next(x for x in json.load(open(ORIG, encoding='utf8'))['nodes'] if x['name'] == 'Sticky Error')
old_err['position'] = [-60, 780]
stickies.append(old_err)

wf['nodes'] = wf['nodes'] + new + stickies
names = [x['name'] for x in wf['nodes']]
assert len(names) == len(set(names)), 'duplicate node names'

# ---------- connections ----------
def main(*targets):
    return {'main': [[{'node': t, 'type': 'main', 'index': 0} for t in out] for out in targets]}

c = {
    'Schedule Daily at 18:00': main(['Read Wady Topics']),
    'Read Wady Topics': main(['Skip Unless Due']),
    'Skip Unless Due': main(['Find First Pending Topic']),
    'Find First Pending Topic': main(['List Existing Blog Posts']),
    'List Existing Blog Posts': main(['Collect Existing Posts']),
    'Collect Existing Posts': main(['If Duplicate Topic']),
    'If Duplicate Topic': main(['Prepare Duplicate Sheet Update'], ['Generate English Blog']),
    'Prepare Duplicate Sheet Update': main(['Mark Topic as Duplicate in Sheet']),
    'Mark Topic as Duplicate in Sheet': main(['Read Wady Topics']),
    'Gemini Model EN': {'ai_languageModel': [[{'node': 'Generate English Blog', 'type': 'ai_languageModel', 'index': 0}]]},
    'Generate English Blog': main(['Clean English Output']),
    'Clean English Output': main(['Generate Arabic Article']),
    'Gemini Model AR': {'ai_languageModel': [[{'node': 'Generate Arabic Article', 'type': 'ai_languageModel', 'index': 0}]]},
    'Generate Arabic Article': main(['Clean Arabic Output']),
    'Clean Arabic Output': main(['Assemble Blog File']),
    'Assemble Blog File': main(['Quality Gate']),
    'Quality Gate': main(['If Quality Passed']),
    'If Quality Passed': main(['Push Blog to GitHub'], ['Decide Retry']),
    'Decide Retry': main(['Retry Writing?']),
    'Retry Writing?': main(['Arabic Only?'], ['Prepare Skipped Sheet Update']),
    'Arabic Only?': main(['Generate Arabic Article'], ['Generate English Blog']),
    'Prepare Skipped Sheet Update': main(['Mark Topic as Skipped in Sheet']),
    'Mark Topic as Skipped in Sheet': main(['Read Wady Topics']),
    'Push Blog to GitHub': main(['Prepare Sheet Update']),
    'Prepare Sheet Update': main(['Mark Topic as Used']),
    'Mark Topic as Used': main(['Wait for Site Deploy']),
    'Wait for Site Deploy': main(['Build Facebook Message']),
    'Build Facebook Message': main(['Post Blog to Facebook Page']),
    'Post Blog to Facebook Page': main(['Output Success']),
    'On This Workflow Failing': main(['Format Failure Row']),
    'Format Failure Row': main(['Log Failure to Sheet']),
}
wf['connections'] = c
for src, outs in c.items():
    assert src in names, src
    for kind in outs.values():
        for out in kind:
            for t in out:
                assert t['node'] in names, t['node']

wf['name'] = 'Wady Cloud Blog Auto Deploy'
# The failure log writes to a tab named "Run Errors" in the same sheet (columns
# Timestamp, Workflow, Failed Node, Error, Execution URL). An empty tab here
# made n8n refuse to publish ("1 node has issues").
for n in wf['nodes']:
    if n['name'] == 'Log Failure to Sheet':
        n['parameters']['sheetName'] = {'__rl': True, 'mode': 'name', 'value': 'Run Errors'}
wf['active'] = False
wf['settings'] = {**wf['settings'], 'timezone': 'Asia/Riyadh'}
assert list(wf.keys()) == orig_keys, (list(wf.keys()), orig_keys)

with open(OUT, 'w', encoding='utf8') as f:
    json.dump(wf, f, ensure_ascii=False, indent=2)
    f.write('\n')
print('wrote', OUT, len(wf['nodes']), 'nodes')
