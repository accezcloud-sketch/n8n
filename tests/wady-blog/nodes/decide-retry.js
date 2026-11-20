// The post failed the Quality Gate (nothing was pushed). Decide without a person:
// - attempts 1 and 2: write the post again, giving Gemini the exact problems;
// - attempt 3 fails too: skip this topic (sheet status "skipped") and the run moves
//   on to the next pending topic.
const MAX_ATTEMPTS = 3;
const gate = $('Quality Gate').first().json;
const plan = $('Collect Existing Posts').first().json;
let attempt = 1;
try {
  // The last time "Retry Writing?" sent a rewrite (its true output), for this topic.
  const prev = $('Retry Writing?').first(0);
  if (prev && prev.json && prev.json.topic === plan.topic && prev.json.retry) attempt = prev.json.attempt + 1;
} catch (e) { /* first failure in this run */ }
const retry = attempt < MAX_ATTEMPTS;
// Only the Arabic half is wrong: rewrite the Arabic only (one Gemini call, not two).
const ARABIC_ISSUE = /Arabic|titleAr|descriptionAr|excerptAr|الأسئلة الشائعة/;
const issues = gate.qualityIssues || [];
const arabicOnly = issues.length > 0 && issues.every(i => ARABIC_ISSUE.test(i));
return [{
  json: {
    ...plan,
    retry,
    attempt,
    arabicOnly,
    retryFeedback: issues.map(i => '- ' + i).join('\n'),
    qualityReport: gate.qualityReport
  }
}];
