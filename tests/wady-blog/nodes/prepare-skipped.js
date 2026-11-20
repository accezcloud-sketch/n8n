// Three attempts failed the Quality Gate: nothing was pushed. Mark the row
// "skipped" (one word: the sheet keeps only topic, status and date; the reasons
// are in this run's output in n8n) and go back to the sheet for the next pending topic. Set the row back to
// "pending" to try the topic again later.
const decision = $('Decide Retry').first().json;
const topicData = $('Find First Pending Topic').first().json;
const row = {};
row[topicData.colA] = topicData.topic;
row[topicData.colB] = 'skipped';
if (topicData.colC) row[topicData.colC] = $now.toFormat('yyyy-MM-dd');
return [{ json: row }];
