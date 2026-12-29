/*! Annotator — Copyright (C) 2026 Heeervas and contributors
 * SPDX-License-Identifier: GPL-3.0-only
 * Free software under the GNU GPL version 3, without any warranty.
 * Source and license: https://github.com/Heeervas/annotator
 * Includes MIT-licensed adaptations; see the notice below in marks.js.
 */
// JSON is private. Never pass this projection to a public renderer or callback.
const LIMIT = 5 * 1024 * 1024;
const json = JSON.stringify;
const copy = value => JSON.parse(json(value));
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 300) => typeof value === 'string' && value.length <= max && !!value.trim();
const same = (left, right) => json(left) === json(right);

function check(ok, message = 'Datos no válidos. Conserva el original.') {
  if (!ok) { throw Error(message); }
}

class ArchiveLimitError extends Error {}

function bounded(raw) {
  check(typeof raw === 'string');
  if (raw.length > LIMIT || new TextEncoder().encode(raw).length > LIMIT) {
    throw new ArchiveLimitError('Máximo 5 MiB. Conserva el archivo y separa los datos.');
  }
  return raw;
}

function parse(raw) {
  bounded(raw);
  try { return JSON.parse(raw); }
  catch { throw Error('JSON dañado. Conserva el original.'); }
}

function readerRows(raw, documentId) {
  // Validate source shape independently of the current edition. Resolve against
  // the actual registry only at navigation time, not during recovery.
  const validator = new NotesStore({docId: documentId, version: 'archive', blocks: {}, chapterIds: [], storage: null});
  const rows = validator.parse(raw);
  for (const note of rows) {
    validator.version = note?.version === 'archive' ? 'archive-2' : 'archive';
    check(!validator.validate(note));
  }
  return rows;
}

function legacyGroups({format, raw}, documentId) {
  if (format === 'reader') { return [[documentId, readerRows(raw, documentId)]]; }
  const data = parse(raw);
  check(['lab', 'vanilla'].includes(format));
  if (Array.isArray(data)) { return [['default', data]]; }
  check(format === 'vanilla' && data?.version === 1 && object(data.groups));
  return Object.entries(data.groups);
}

function legacyComment(format, row) {
  check(object(row) && text(row.id));
  if (format === 'lab') {
    check(text(row.componentId) && text(row.variantId) && typeof row.selector === 'string');
    check([row.rx, row.ry].every(Number.isFinite));
  }
  const comment = format === 'vanilla' ? row.feedback : row.comment;
  check(text(comment, 100000));
  return comment;
}

function indexOriginals(originals, documentId) {
  const scopes = new Map(), rows = [];
  check(originals.length <= 10000);
  for (const source of originals) {
    check(object(source) && text(source.key, 1000));
    const {format, key} = source;
    for (const [group, items] of legacyGroups(source, documentId)) {
      check(text(group, 100000) && Array.isArray(items));
      const identity = json([format, key, group]);
      if (!scopes.has(identity)) { scopes.set(identity, new Map()); }
      const entries = scopes.get(identity);
      for (const original of items) {
        const comment = legacyComment(format, original);
        const prior = entries.get(original.id);
        check(!prior || same(prior.original, original), 'Conflicto de identidad. Conserva ambos archivos.');
        check(!prior || prior.source !== source, 'Identidad duplicada en el original.');
        entries.set(original.id, {source, original});
        if (!prior) { rows.push({format, key, group, original, comment}); }
        check(rows.length <= 10000);
      }
    }
  }
  return rows;
}

function validateNote(note, draft = false) {
  check(object(note) && text(note.id) && typeof note.comment === 'string');
  check(note.comment.length <= 100000 && (draft || note.comment.trim()));
  validateTarget(note.target);
}

function matchingNote(draft, notes) {
  const saved = notes.find(note => note.id === draft.id);
  check(!saved || same(saved.target, draft.target), 'Conflicto de destino. Conserva ambas versiones.');
  return saved;
}

function validateState(data, scope) {
  check(data?.schema === 'annotator/1' && same(data.scope, scope), 'Documento, grupo o versión incompatible.');
  check(Array.isArray(data.notes) && data.notes.length <= 10000 && Array.isArray(data.originals));
  const ids = new Set();
  for (const note of data.notes) {
    validateNote(note);
    check(!ids.has(note.id));
    ids.add(note.id);
  }
  if (data.draft !== null) {
    validateNote(data.draft, true);
    matchingNote(data.draft, data.notes);
  }
  return indexOriginals(data.originals, scope[1]);
}

function mergeState(current, incoming) {
  const notes = new Map(current.notes.map(note => [note.id, note]));
  for (const note of incoming.notes) {
    check(!notes.has(note.id) || same(notes.get(note.id), note), 'Conflicto de nota. Conserva ambos archivos.');
    if (!notes.has(note.id)) { notes.set(note.id, note); }
  }
  const draft = current.draft || incoming.draft;
  check(!incoming.draft || same(draft, incoming.draft), 'Conflicto de borrador. Conserva ambos archivos.');
  if (draft) {
    const base = (incoming.draft ? incoming : current).notes.find(note => note.id === draft.id);
    check(same(base, notes.get(draft.id)), 'Conflicto de borrador y nota. Conserva ambos archivos.');
  }
  const sources = [...current.originals, ...incoming.originals];
  const originals = [...new Map(sources.map(source => [json(source), source])).values()];
  return {...current, notes: [...notes.values()], draft, originals};
}
