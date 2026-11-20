// The topic repeats an existing article or an already published topic: nothing
// is written. The status column gets "duplicate: <what it repeats>" so the row is
// not picked again, and the run goes back to the sheet for the next pending topic.
// Reword the topic and set it back to "pending" to write it anyway.
const plan = $('Collect Existing Posts').first().json;
const topicData = $('Find First Pending Topic').first().json;
const row = {};
row[topicData.colA] = topicData.topic;
row[topicData.colB] = ('duplicate: ' + plan.duplicateOf + ' (' + plan.duplicateReason + ')').slice(0, 1000);
if (topicData.colC) row[topicData.colC] = $now.toFormat('yyyy-MM-dd');
return [{ json: row }];
