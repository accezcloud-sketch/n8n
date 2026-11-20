// The topic repeats an existing article or an already published topic: nothing
// is written. The status column gets the single word "duplicate" (the sheet keeps
// only topic, status and date; what it repeats is in this run's output in n8n), so
// the row is not picked again, and the run goes back to the sheet for the next pending topic.
// Reword the topic and set it back to "pending" to write it anyway.
const plan = $('Collect Existing Posts').first().json;
const topicData = $('Find First Pending Topic').first().json;
const row = {};
row[topicData.colA] = topicData.topic;
row[topicData.colB] = 'duplicate';
if (topicData.colC) row[topicData.colC] = $now.toFormat('yyyy-MM-dd');
return [{ json: row }];
