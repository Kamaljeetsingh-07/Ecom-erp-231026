const { test } = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { loadTs } = require('./helpers.cjs');
const { splitContentLines, normalizeContentNewlines } = loadTs('lib/content-lines.ts');

test('Excel list cells split only at explicit line separators and preserve punctuation', () => {
  const expected = ['Strong, durable; polished | finish', 'Easy to clean, install'];
  for (const separator of ['\\n', '\n', '\r\n', '\r', '\\r\\n']) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ['Features'], [`  ${expected[0]}${separator}${separator}${expected[1]}  `],
    ]), 'Content');
    const read = XLSX.read(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
    const [row] = XLSX.utils.sheet_to_json(read.Sheets.Content, { raw: false });
    assert.deepEqual(splitContentLines(row.Features), expected);
  }
  assert.deepEqual(splitContentLines('One point, with commas; and semicolons'), ['One point, with commas; and semicolons']);
  assert.deepEqual(splitContentLines('  \\n\r\n  '), []);
  assert.equal(normalizeContentNewlines('First, clause; text\\nNext line'), 'First, clause; text\nNext line');
});
