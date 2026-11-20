// Picks the first row whose status (column B) is "pending".
// The run comes back here after a topic is skipped (failed the Quality Gate 3
// times) or is a duplicate, so the next pending topic is written in the same
// run. At most 3 topics per run, so a bad sheet can never loop for long.
const MAX_TOPICS_PER_RUN = 3;
if ($runIndex >= MAX_TOPICS_PER_RUN) return [];

const items = $input.all();
if (!items || items.length === 0) {
  throw new Error('No data received from Google Sheets. Check the sheet ID, tab name, and permissions.');
}
for (let i = 0; i < items.length; i++) {
  const row = items[i].json;
  const keys = Object.keys(row).filter(k => k !== 'row_number');
  const colA = keys[0];
  const colB = keys[1];
  const colC = keys.length > 2 ? keys[2] : null;
  const status = colB && row[colB] != null ? row[colB].toString().toLowerCase().trim() : '';
  if (status === 'pending' && row[colA] && row[colA].toString().trim()) {
    // Kept exactly as written in the sheet: the sheet update matches the row by this value.
    const topic = row[colA].toString();
    return [{ json: { topic, rowNumber: row.row_number || (i + 2), colA, colB, colC } }];
  }
}
// A later pass (after a skipped or duplicate topic) ends quietly when nothing is left.
if ($runIndex > 0) return [];
throw new Error('No pending topics found in the Wady Topics sheet (column B must contain "pending").');
