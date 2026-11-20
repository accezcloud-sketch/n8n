# Wady blog automation (November 2026 version): notes for the owner

## In short

The new version works like the Accez one: nobody has to approve posts. Before anything goes to the website, the workflow checks the article against the site's rules and fixes what it can by itself, including long dashes, `>>` and `===` lines, bold, broken or unwanted links, images, tables, numbered lists, broken FAQ formatting, repeated FAQ headings, unsourced statistics, Levantine month names, descriptions over 160 characters and invented quotes.

If an article still fails, Gemini writes it again and is told exactly what was wrong. It gets up to 3 attempts. After that the topic is marked `skipped: <reasons>` in the sheet and the next topic is written in the same run. A topic that repeats an existing article is marked `duplicate: ...` and skipped too. The Arabic version is now written natively from the English brief instead of being translated. Facebook is posted 5 minutes after the commit, once the page is live.

## Links inside articles

The site can now show links in article text, so each article may link to 2 to 3 other pages of the site per language, for example a service page or an older article. Both writing prompts get the list of addresses allowed for their language (`/en/...` for English, `/ar/...` for Arabic): the site pages plus every existing article from the GitHub listing. If that listing fails, only the site pages are offered.

The **Quality Gate** keeps a link only when it is written correctly and points to an address in that list. Any other link becomes plain text (its words stay, the link goes): links to other websites, to pages that do not exist, to the other language, to the article itself, links in a heading, in a FAQ question or in the summary block at the top, a second link to the same page, a 4th link in one language, and broken link syntax. Images are still removed. Anything link-shaped that is still left after these fixes stops the post, so a file the site's test would reject is never pushed.

The list of site pages is one list, `STATIC_LINK_TARGETS`, at the top of the **Collect Existing Posts** node. When the site gets a new page (for example a FAQ page or blog topic pages), add one line there, such as `'/faq',`. The prompts and the Quality Gate both read it from that node. It has to match the list in the site's `tests/content.test.mjs`. The limit of 3 links per language is `LINKS_MAX` at the top of **Quality Gate**.

File: `workflows/wady-blog-auto-deploy.json` (name "Wady Cloud Blog Auto Deploy", inactive). It is built by `tests/wady-blog/build.py` from the version before this rework, kept as `tests/wady-blog/wady-blog-auto-deploy.before.json`. The credential references are the same ones as before and no new ones were added.

## Cover pictures

The workflow does not make images, and it does not need to. The website draws every article's cover itself (src/lib/cover-art.ts) from what the workflow already writes: the English title and excerpt pick one of 28 pictures by subject (email, ads, reviews, local SEO, checkout, security and so on), and if no subject word matches, the article's service number (01 to 08) picks the service picture. Each article gets its own variation, the same picture is used in both languages, and it is also the share image on WhatsApp and social media. The Quality Gate already stops any post without a valid service number, so every new article always gets a correct cover. To add a picture for a new subject later, add a drawing and a keyword line in cover-art.ts; the site's tests check both.

## Import and test safely (later, in the n8n UI)

1. Back up first: export the current "Wady Cloud Blog Auto Deploy" from n8n (Download). Keep it as the rollback.
2. Workflows, then Import from File, and pick `workflows/wady-blog-auto-deploy.json`. It arrives as a new, inactive workflow with the same name as the old one, and the old one keeps running. Do not activate both, or two posts could be published on the same day.
3. Open every node that has a credential (Sheets, GitHub, Gemini, Facebook) and confirm the credential is attached with no "not found" badge.
4. For a dry run, make a test copy of the new workflow and disconnect **If Quality Passed → Push Blog to GitHub**. Also disconnect the duplicate and skip branches into the Mark ... in Sheet nodes. Then **Execute Workflow** and read the **Quality Gate** output: `qualityReport`, `autoFixes` and `fileContent`. Nothing is published or changed in the sheet. Delete the test copy afterwards.
5. Optional local check: paste `fileContent` into `src/content/blog/<slug>.md` in the site repo, run `npm test`, then delete the file.
6. For the real switch: deactivate the old workflow, then activate the new one.
7. Error log: Workflow Settings → Error Workflow → choose this workflow itself. It gets a new ID on import, so this has to be set after the import. Then open **Log Failure to Sheet** and pick the `Run Errors` tab. Create the tab first with the headers Timestamp, Workflow, Failed Node, Error, Execution URL.
8. After the first live run, check that the commit landed on `master`, the site deployed, the sheet row is `used`, and the Facebook post appeared.

## What was tested (offline: run `node tests/wady-blog/test.cjs` from the repo root; output in `tests/wady-blog/test-output.txt`)

108 checks, all passing (82 before links were added). The site checks now use the site version with the link rules. The harness runs the workflow's own Code nodes and expressions, follows its connections, and fakes Gemini, GitHub, Sheets and Facebook. It covers:

- A clean article is committed unchanged.
- A draft full of defects is fixed and committed on the first try, and the file passes the site's own `tests/content.test.mjs`, with its 2 valid links per language kept.
- Links: valid ones are kept unchanged; links to missing pages, the other language, other websites or the article itself, links in headings, FAQ questions or the summary, repeats and a 4th link become plain text; 20 kinds of broken link syntax are cleaned and the results pass the site test; the prompts list exactly the allowed addresses.
- An article that cannot be fixed gets 3 attempts, is marked skipped, and the next topic is published.
- Duplicates of an existing article or of a used sheet topic are skipped.
- An Arabic-only failure reruns only the Arabic step.
- The cadence gate still works.
- After the gate's fixes, all 68 current articles pass the site test.

## Not verified

- The new version was not run in n8n. Some behaviour is copied from the Accez workflow, which the README says runs live, rather than tested here: loops back to the sheet, `$runIndex`, `$('Retry Writing?').first(0)`, the Wait node, and the GitHub "list" operation.
- The GitHub list reads the repo's default branch. It assumes that branch is `master`.
- The JSON in the n8n repo is from August. If the live workflow was edited in the UI since then, those edits are not in this version.
- Real Gemini output quality, and how often it now needs a rewrite or a skip.
- Whether Gemini picks useful links and natural anchor text. The prompts now list about 80 addresses per language, one more with every new article.
- Choices you may want to change:
  - Sentences with percentages or "studies show" are removed, apart from VAT 15% and discount offers.
  - SAR prices are kept (switch `REMOVE_PRICE_FIGURES` in **Quality Gate**).
  - Older articles that lack the summary block would not pass the gate. This only matters for new posts.
- The duplicate check matches words in file names and used sheet topics, so it can miss near-duplicates that use different wording.
