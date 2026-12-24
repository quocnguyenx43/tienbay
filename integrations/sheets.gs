/**
 * tienbay: Google Sheets receiver. It adds one row per transaction to the first sheet.
 *
 * Deploy:
 *   1. Open your Google Sheet, then Extensions > Apps Script.
 *   2. Replace the code with this file and change SECRET below.
 *   3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *   4. Copy the URL that ends in /exec.
 *   5. Set the Worker secrets SHEETS_WEBHOOK_URL (that URL) and SHEETS_SECRET (the same value as SECRET).
 * After a code change, edit the deployment and choose "New version", or the URL keeps running the old code.
 */

// CHANGE ME: a long random text, the same as the Worker secret SHEETS_SECRET.
const SECRET = 'CHANGE_ME';

const HEADERS = ['id', 'time', 'bank', 'direction', 'amount', 'balance', 'counterparty', 'memo', 'category', 'image'];

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (SECRET === 'CHANGE_ME') return reply({ ok: false, error: 'change SECRET in the script first' });
    if (data.secret !== SECRET) return reply({ ok: false, error: 'wrong secret' });
    if (!data.id) return reply({ ok: false, error: 'no id' });

    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      return reply(appendRow(data));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return reply({ ok: false, error: String((error && error.message) || error).slice(0, 200) });
  }
}

function appendRow(data) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);

  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    if (ids.some((row) => row[0] === data.id)) return { ok: true, duplicate: true };
  }

  sheet.appendRow(HEADERS.map((header) => cell(data[header])));
  // Write before the lock is released, so the next request sees this id.
  SpreadsheetApp.flush();
  return { ok: true };
}

function cell(value) {
  if (value === null || value === undefined) return '';
  // A leading apostrophe stops Sheets from reading the text as a formula.
  if (typeof value === 'string' && /^[=+\-@]/.test(value)) return "'" + value;
  return value;
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
