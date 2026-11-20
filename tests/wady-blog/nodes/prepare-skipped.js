// Three attempts failed the Quality Gate: nothing was pushed. Mark the row
// "skipped" with the reasons (kept for the record, nobody has to act on it) and
// go back to the sheet for the next pending topic. Set the row back to
// "pending" to try the topic again later.
const decision = $('Decide Retry').first().json;
const topicData = $('Find First Pending Topic').first().json;
const row = {};
row[topicData.colA] = topicData.topic;
row[topicData.colB] = ('skipped: ' + decision.qualityReport).slice(0, 1000);
if (topicData.colC) row[topicData.colC] = $now.toFormat('yyyy-MM-dd');
return [{ json: row }];
