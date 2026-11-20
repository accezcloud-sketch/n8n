# Accez vs Wady blog automation

Sources: `/Users/ali/Desktop/n8n/workflows/accez-blog-auto-deploy.json` (Nov 7) and `wady-blog-auto-deploy.json` (Aug 11). Both files are records. n8n keeps the running copy in its own database, so the live Wady workflow may have been edited in the UI since August.

## What Accez does for quality that Wady does not

| Area | Accez (node names) | Wady today |
|---|---|---|
| Automatic checks before publishing | **Quality Gate** checks frontmatter, lengths, AR marker, exact headings, dashes, unsourced figures, product claims, links, closing line and language mixing, then **If Quality Passed** | None. Gemini output goes straight to **Push Blog to GitHub** |
| Automatic fixes | **Quality Gate** "fix first" pass: dashes, statistics, false claims, broken links, generic or template headings, wrong-language lines, meta lengths, missing fields. **Combine English and Arabic** pins the Arabic headings | **Assemble Blog File** only turns `*` bullets into `-`, `###` into `##` and strips `**bold**` |
| Retry, then skip | **Decide Retry**, **Retry Writing?**, **Arabic Only?**: up to 3 attempts, the problems go back into the prompt, only the Arabic step reruns if only Arabic is wrong. Then **Prepare/Mark Topic as Skipped in Sheet** and a loop back to the sheet (max 3 topics per run) | No retry on content. A bad post is published; a Gemini error stops the run |
| Duplicate check | **List Existing Blog Posts**, **Collect Existing Posts** (slug and word overlap), **If Duplicate Topic**, **Mark Topic as Duplicate in Sheet**, loop to the next topic | None. A slug that already exists makes the GitHub push fail every day |
| Images | Unsplash search with filters, used-cover list, **Use Default Cover** fallback | Not needed: the site draws covers from `serviceNum` + slug (`src/lib/cover-art.ts`) |
| Arabic writing | Separate Arabic step written "as natural MSA, not a literal translation", exact headings enforced in code | Arabic step is a "localization" of the English, FAQ heading pinned in the prompt only |
| Slug handling | From the topic, cut on a word, no dangling small words, apostrophes dropped, checked against existing posts | From the Gemini title, apostrophes become `-s-` (`brand-s-voice`), cut can end on a small word, never checked |
| Error alerts | Red execution only (no error workflow) | Error Trigger branch writing to a `Run Errors` tab, but the tab is not selected and the workflow's Error Workflow setting is not set, so it is likely not active |
| Scheduling | Every 2 days at 10:00, timezone set in workflow settings | Daily 18:00 trigger + **Skip Unless Due** cadence gate (better: a failed run retries tomorrow). No timezone in workflow settings |
| After publishing | **Wait for Site Deploy** (5 min), IndexNow, Facebook, report | Facebook immediately after the push (link preview can be fetched before the page exists) |

## Bugs and risks in the current Wady workflow

1. No validation: everything Gemini writes reaches `master` and deploys. The site history shows the results: `>>` lines, `===` separators, pasted-twice articles and duplicate FAQ headings in 6 posts, numbered lists the renderer merges into one paragraph, FAQ answers inside the quote.
2. The prompt itself causes rule breaks: it tells Gemini to attribute quotes with "— Sarah, founder" (long dash and an invented person) and to put "a number ... or a cost range in SAR" in the summary (invites unsourced statistics; 23 of the current posts contain percentages).
3. Descriptions are never limited to 160 characters (the site test fails on longer ones).
4. Arabic `dateAr` uses Levantine month names (تشرين الثاني). The site now ignores it, but the body text can still contain them.
5. Slug collision: if a title repeats an existing slug, the GitHub create fails, the topic stays `pending`, and the same topic is retried every day.
6. No duplicate check, so similar topics become near-duplicate articles.
7. The Facebook message contains "— — —" (long dashes) and links `wady.cloud` (redirects to www).
8. Failure logging is set up only on paper (empty sheet tab, no Error Workflow setting). The new version removes this branch: failed runs show in n8n's Executions tab.
9. `Clean English/Arabic Output` throw on an empty answer, so one empty Gemini reply ends the run instead of being retried.
