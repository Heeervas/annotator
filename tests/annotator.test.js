const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const script = path.join(__dirname, '../scripts/build_annotator.py');
const bundle = execFileSync(process.env.PYTHON || 'python3', ['-B', script, '-'], {encoding: 'utf8'});
const load = new Function('window', bundle + '\nreturn window;');
const {Annotator} = load({});
const options = {storageKey: 'key', documentId: 'synthetic', group: 'review', storage: null};

function reader(id) {
  return {id, scope: 'document', docId: 'synthetic', version: '1', chapterId: null,
    blockId: null, kind: null, start: null, end: null, quote: '', createdAt: '2026-01-01',
    updatedAt: '2026-01-01', comment: 'same'};
}

test('private rescue retains different identities for equal reader payloads', () => {
  const store = Annotator.openStore(options);
  const notes = ['one', 'two'].map(reader);
  const raw = JSON.stringify({schema: 1, docId: 'synthetic', notes}, null, 2);
  store.importLegacy('reader', 'old', raw);
  const clean = Annotator.openStore(options);
  clean.restore(store.backup());
  clean.restore(store.backup());
  assert.deepEqual(clean.legacy().map(row => row.original), notes);
  assert.equal(JSON.parse(clean.backup()).originals[0].raw, raw);
  assert.throws(() => clean.importLegacy('reader', 'old', raw.replace('same', 'edited')), /conflicto/i);
  assert.equal(clean.backup(), store.backup());
});

test('reject malformed, foreign and oversized input before any partial import', () => {
  const store = Annotator.openStore(options);
  const before = store.backup();
  const raw = JSON.stringify({schema: 2, docId: 'synthetic', notes: [reader('good'), {}]});
  assert.throws(() => store.importLegacy('reader', 'old', raw));
  assert.throws(() => store.restore(before.replace('review', 'sibling')));
  assert.throws(() => store.restore(before + ' '.repeat(5 * 1024 * 1024)));
  assert.equal(store.backup(), before);
});

test('edits retain the saved target; reject even a draft changed immediately before commit', () => {
  const store = Annotator.openStore(options);
  const geometry = {width: 320, height: 640, scrollX: 0, scrollY: 0};
  const target = {kind: 'document', context: {}, geometry, elements: []};
  const note = {id: 'p', target, comment: 'initial'};
  store.edit(note);
  store.commit();
  const other = {...note, target: {...target, kind: 'chapter', chapterId: 'other'}};
  assert.throws(() => store.edit(other));
  store.edit({...note, comment: 'editing'});
  store.state.draft.target = other.target;
  assert.throws(() => store.commit());
  assert.deepEqual(store.list(), [note]);
  store.edit(null);
  store.edit({...note, comment: 'valid'});
  const fresh = Annotator.openStore(options);
  fresh.restore(store.backup());
  fresh.commit();
  assert.deepEqual(fresh.list(), [{...note, comment: 'valid'}]);
});

test('a newer draft queued before the lock settles is persisted, not acknowledged early', async () => {
  const writes = new Map(), releases = [];
  const storage = {getItem: key => writes.get(key) ?? null, setItem: (key, value) => writes.set(key, value)};
  const locks = {request(key, save) {
    const result = save();
    return new Promise(resolve => releases.push(() => resolve(result)));
  }};
  const store = load({navigator: {locks}}).Annotator.openStore({...options, storage});
  const geometry = {width: 320, height: 640, scrollX: 0, scrollY: 0};
  const target = {kind: 'document', context: {}, geometry, elements: []};
  store.edit({id: 'same', target, comment: 'first'});
  const second = store.edit({id: 'same', target, comment: 'latest'});
  releases.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(JSON.parse(writes.get(store.key)).draft.comment, 'latest');
  releases.shift()();
  assert.equal(await second, true);
  const sibling = Annotator.openStore({...options, storage, group: 'separate'});
  assert.equal(sibling.draft(), null);
  assert.throws(() => sibling.restore(store.backup()), /incompatible/);
});
