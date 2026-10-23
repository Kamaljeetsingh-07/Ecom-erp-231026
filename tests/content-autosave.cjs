const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./helpers.cjs');
const { ContentAutosave } = loadTs('lib/content-autosave.ts');
const memory = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
};
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test('backs up immediately, coalesces typing, and drains newer input after a slow save', async () => {
  const storage = memory(); const gate = deferred(); const saved = [];
  const editor = new ContentAutosave('slow', async value => { saved.push(value); if (saved.length === 1) await gate.promise; }, storage, () => {});
  editor.restore(''); editor.change('a'); editor.change('ab');
  assert.equal(storage.getItem('slow'), '"ab"');
  const result = editor.flush();
  editor.change('abc'); editor.change('abcd');
  assert.deepEqual(saved, ['ab']);
  gate.resolve(); assert.equal(await result, true);
  assert.deepEqual(saved, ['ab', 'abcd']);
  assert.equal(storage.getItem('slow'), null); editor.dispose();
});

test('failed save retains draft; reopening recovers and retries it', async () => {
  const storage = memory();
  const editor = new ContentAutosave('recovery', async () => { throw Error('offline'); }, storage, () => {});
  editor.restore('old'); editor.change('new');
  assert.equal(await editor.flush(), false);
  assert.equal(storage.getItem('recovery'), '"new"');
  editor.dispose();
  const saved = [];
  const reopened = new ContentAutosave('recovery', async value => { saved.push(value); }, storage, () => {});
  assert.equal(reopened.restore('old'), 'new');
  await reopened.flush(); assert.deepEqual(saved, ['new']);
  assert.equal(storage.getItem('recovery'), null); reopened.dispose();
});

test('close flushes before 300ms and empty content is a real edit', async () => {
  const saved = [];
  const editor = new ContentAutosave('close', async value => { saved.push(value); }, memory(), () => {});
  editor.restore('text'); editor.change(''); editor.dispose();
  await editor.flush(); assert.deepEqual(saved, ['']);
});

test('no database write on initial load; automatic save runs within the scheduled window', async () => {
  const saved = [];
  const editor = new ContentAutosave('timer', async value => { saved.push(value); }, memory(), () => {});
  editor.restore('initial'); assert.deepEqual(saved, []);
  editor.change('typed');
  await new Promise(r => setTimeout(r, 350));
  assert.deepEqual(saved, ['typed']); editor.dispose();
});

test('browser backup failure does not block database writes or claim recovery is available', async () => {
  const statuses = []; const saved = [];
  const storage = { getItem: () => null, setItem: () => { throw Error('quota'); }, removeItem: () => {} };
  const editor = new ContentAutosave('quota', async value => saved.push(value), storage, (status, backup) => statuses.push([status, backup]));
  editor.restore(''); editor.change('text'); await editor.flush();
  assert.deepEqual(saved, ['text']); assert.ok(statuses.some(([s, b]) => s === 'pending' && b === false)); editor.dispose();
});

test('reopening supersedes pending writes from the closed editor', async () => {
  const storage = memory(); const gate = deferred(); const saved = [];
  const old = new ContentAutosave('reopen', async value => { saved.push(value); await gate.promise; }, storage, () => {});
  old.restore(''); old.change('a'); const running = old.flush(); old.change('ab'); old.dispose();
  const next = new ContentAutosave('reopen', async value => { saved.push(value); }, storage, () => {});
  assert.equal(next.restore(''), 'ab'); next.change('abc');
  gate.resolve(); await running; await next.flush();
  assert.deepEqual(saved, ['a', 'abc']); next.dispose();
});

test('database writer serializes creation, updates existing rows, and separates A+ content', async () => {
  const { saveContentRecord } = loadTs('lib/save-content.ts');
  const original = global.fetch; const records = new Map(); const requests = [];
  global.fetch = async (_url, options) => {
    const body = JSON.parse(options.body); requests.push(body);
    const identity = body.operation === 'insert'
      ? [body.values.company_id, body.values.sku_id, body.values.platform].join(':')
      : body.filters.filter(f => ['company_id','sku_id','platform'].includes(f.column)).map(f => f.value).join(':');
    let data;
    if (body.operation === 'select') data = records.get(identity) || null;
    if (body.operation === 'insert') {
      assert.equal(records.has(identity), false, 'must not create duplicate records');
      data = { ...body.values, id: String(records.size + 1) }; records.set(identity, data);
    }
    if (body.operation === 'update') {
      const id = body.filters.find(f => f.column === 'id').value;
      data = [...records.values()].find(r => r.id === id); Object.assign(data, body.values);
    }
    return { ok: true, json: async () => ({ data, error: null }) };
  };
  try {
    await Promise.all([
      saveContentRecord('images','company','sku','content',{image_content:'first',storage_path:'text-content-only'}),
      saveContentRecord('images','company','sku','content',{image_content:'latest',storage_path:'text-content-only'}),
    ]);
    await saveContentRecord('images','company','sku','aimage_content',{aimage_content:'A+',storage_path:'text-content-only'});
    assert.equal(records.get('company:sku:content').image_content, 'latest');
    assert.equal(records.get('company:sku:aimage_content').aimage_content, 'A+');
    assert.equal(requests.filter(r => r.operation === 'insert').length, 2);
    assert.equal(requests.filter(r => r.operation === 'select').length, 2, 'later autosaves should update by known ID without another lookup');
  } finally { global.fetch = original; }
});
