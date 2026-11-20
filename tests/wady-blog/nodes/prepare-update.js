// Runs right after a successful push: column B = "used", column C = today.
const t = $('Quality Gate').first().json;
const row = {};
row[t.colA] = t.topic;
row[t.colB] = 'used';
if (t.colC) row[t.colC] = t.todayDate;
return [{ json: row }];
