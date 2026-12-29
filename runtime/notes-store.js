
(function (root, factory) {
  const NotesStore = factory();
  if (typeof module === 'object' && module.exports) module.exports = NotesStore;
  if (root) root.NotesStore = NotesStore;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const MAX_IMPORT = 5 * 1024 * 1024;
  const MAX_NOTES = 10000;
  const MAX_COMMENT = 100000;
  const FIELDS = ['docId', 'version', 'scope', 'chapterId', 'blockId', 'kind', 'quote', 'start', 'end', 'comment'];
  const NOTE_FIELDS = new Set(['id', ...FIELDS, 'createdAt', 'updatedAt', 'anchor']);
  const PART_FIELDS = ['rootType', 'rootId', 'chapterId', 'kind', 'start', 'end', 'quote'];
  const PROJECTED_PART_FIELDS = [...PART_FIELDS, 'projection'];
  const MAX_QUOTE = 100000;

  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function bounded(value, limit) { return typeof value === 'string' && value.length <= limit; }
  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'note-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
  }
  function copyNote(note) {
    if (!note.anchor) return {...note};
    return {...note, anchor: {...note.anchor, parts: note.anchor.parts.map(part => ({...part})), separators: [...note.anchor.separators]}};
  }
  function sameAnchor(a, b) {
    if (!a || !b) return a === b;
    return a.type === b.type && a.parts.length === b.parts.length && a.separators.length === b.separators.length &&
      a.parts.every((part, i) => PROJECTED_PART_FIELDS.every(key => part[key] === b.parts[i][key])) && a.separators.every((gap, i) => gap === b.separators[i]);
  }
  function sameContent(a, b) { return FIELDS.every(field => a[field] === b[field]) && sameAnchor(a.anchor, b.anchor); }
  function exactKeys(value, keys) { return object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)); }
  function validPartKeys(part) {
    if (!Object.hasOwn(part, 'projection')) return exactKeys(part, PART_FIELDS);
    return exactKeys(part, PROJECTED_PART_FIELDS) && part.projection === 'nbsp-space' &&
      typeof part.quote === 'string' && part.quote.includes('\u00a0');
  }
  function nativePartQuote(part) { return part.projection === 'nbsp-space' ? part.quote.replace(/\u00a0/g, ' ') : part.quote; }
  function validPart(part) {
    if (!object(part) || !validPartKeys(part) || !['block', 'source'].includes(part.rootType)) return false;
    const chapter = part.chapterId === null ? part.rootType === 'source' : bounded(part.chapterId, 300) && !!part.chapterId;
    return chapter && bounded(part.rootId, 300) && !!part.rootId && ['original', 'summary'].includes(part.kind) &&
      bounded(part.quote, MAX_QUOTE) && !!part.quote && Number.isSafeInteger(part.start) && Number.isSafeInteger(part.end) && part.start >= 0 && part.end > part.start;
  }
  function validParts(parts) {
    const previous = new Map(); let characters = 0;
    for (const part of parts) {
      if (!validPart(part)) return false;
      characters += part.quote.length;
      const key = part.rootType + ':' + part.rootId, before = previous.get(key);
      if (characters > MAX_QUOTE || part.end - part.start !== part.quote.length) return false;
      if (before && (part.start < before.end || part.chapterId !== before.chapterId || part.kind !== before.kind)) return false;
      previous.set(key, part);
    }
    return true;
  }
  function reconstructed(anchor, quote) {
    let result = '';
    for (let i = 0; i < anchor.separators.length; i++) {
      const gap = anchor.separators[i];
      if (!bounded(gap, MAX_QUOTE) || /[^ \t\r\n\f]/.test(gap)) return false;
      result += gap + (anchor.parts[i] ? nativePartQuote(anchor.parts[i]) : '');
      if (result.length > MAX_QUOTE) return false;
    }
    return result === quote;
  }
  function escapeQuote(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function printable(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n'); }
  function byteLength(s) { return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : Buffer.byteLength(s, 'utf8'); }

  class NotesStore {
    constructor({docId, version, blocks, chapterIds, textRoots = {}, storage, key, onWarning} = {}) {
      if (!bounded(docId, 300) || !docId || !bounded(version, 300) || !version || !object(blocks) || !object(textRoots) || !Array.isArray(chapterIds)) {
        throw new TypeError('NotesStore needs docId, version, blocks and chapterIds');
      }
      this.docId = docId;
      this.version = version;
      this.blocks = blocks;
      this.textRoots = textRoots;
      this.schema = 1;
      this.upgraded = false;
      this.upgradeRaw = null;
      this.chapterIds = new Set(chapterIds);
      this.storage = storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : storage;
      this.key = key || 'reader-notes:' + encodeURIComponent(docId);
      this.onWarning = typeof onWarning === 'function' ? onWarning : () => {};
      this.notes = [];
      this.loadedRaw = null;
      this.recoveryRaw = null;
      this.readOnly = false;
      this.dirty = false;
      this.status = 'ready';
    }

    warn(message) { this.onWarning(message); }
    get blocked() { return ['corrupt', 'incompatible'].includes(this.status); }
    envelope(notes = this.notes) { return {schema: this.schema === 2 || notes.some(note => note.anchor) ? 2 : 1, docId: this.docId, notes}; }
    static selectionParts(note) {
      if (note.anchor) return note.anchor.parts.map(part => ({...part}));
      return note.scope === 'selection' ? [{rootType: 'block', rootId: note.blockId, chapterId: note.chapterId,
        kind: note.kind, quote: note.quote, start: note.start, end: note.end}] : [];
    }
    static passage(part) { return (part.chapterId || 'Documento') + ' · ' + part.rootId + ' · ' + part.kind + ' · ' + part.start + '–' + part.end + (part.projection ? ' · NBSP a espacio (cita nativa)' : ''); }
    validate(note) {
      if (!this.validFields(note)) return 'invalid note fields';
      if (Object.hasOwn(note, 'anchor')) return note.scope === 'selection' ? this.segmentedAnchor(note) : 'invalid segmented scope';
      if (note.scope === 'document') return this.documentAnchor(note);
      if (note.scope === 'chapter') return this.chapterAnchor(note);
      return this.selectionAnchor(note);
    }
    validFields(note) {
      if (!object(note) || note.docId !== this.docId) return false;
      const strings = ['id', 'version'].every(key => bounded(note[key], 300) && !!note[key]);
      const comment = bounded(note.comment, MAX_COMMENT) && !!note.comment.trim();
      const dates = ['createdAt', 'updatedAt'].every(key => bounded(note[key], 50) && Number.isFinite(Date.parse(note[key])));
      return strings && comment && dates && ['document', 'chapter', 'selection'].includes(note.scope) &&
        Object.keys(note).every(key => NOTE_FIELDS.has(key));
    }
    emptyTextAnchor(note) {
      return note.blockId === null && note.kind === null && note.quote === '' && note.start === null && note.end === null;
    }
    documentAnchor(note) {
      return note.chapterId === null && this.emptyTextAnchor(note) ? null : 'invalid document anchor';
    }
    chapterAnchor(note) {
      if (!bounded(note.chapterId, 300) || !note.chapterId || !this.emptyTextAnchor(note)) return 'invalid chapter anchor';
      return note.version === this.version && !this.chapterIds.has(note.chapterId) ? 'unknown chapter' : null;
    }
    selectionAnchor(note) {
      const identifiers = ['chapterId', 'blockId'].every(key => bounded(note[key], 300) && !!note[key]);
      if (!identifiers || !['original', 'summary'].includes(note.kind) || !bounded(note.quote, 100000) || !note.quote) return 'invalid selection anchor';
      if (!Number.isSafeInteger(note.start) || !Number.isSafeInteger(note.end) || note.start < 0 || note.end <= note.start) return 'invalid selection anchor';
      if (note.version !== this.version) return null;
      return this.matchesBlock(note) ? null : 'quote does not match report text';
    }
    segmentedAnchor(note) {
      const empty = ['chapterId', 'blockId', 'kind', 'start', 'end'].every(key => note[key] === null);
      const a = note.anchor;
      if (!empty || !bounded(note.quote, MAX_QUOTE) || !note.quote || !exactKeys(a, ['type', 'parts', 'separators'])) return 'invalid segmented anchor';
      if (a.type !== 'segments' || !Array.isArray(a.parts) || !a.parts.length || a.parts.length > MAX_QUOTE) return 'invalid segmented parts';
      if (!Array.isArray(a.separators) || a.separators.length !== a.parts.length + 1) return 'invalid layout separators';
      if (!validParts(a.parts) || !reconstructed(a, note.quote)) return 'invalid segmented quotation';
      if (note.version === this.version && !a.parts.every(part => this.matchesRoot(part))) return 'quote does not match report text';
      return null;
    }
    matchesRoot(part) {
      const roots = part.rootType === 'block' ? this.blocks : this.textRoots;
      const source = Object.hasOwn(roots, part.rootId) ? roots[part.rootId] : null;
      return !!source && source.chapterId === part.chapterId && source.kind === part.kind &&
        typeof source.text === 'string' && source.text.slice(part.start, part.end) === part.quote && part.end <= source.text.length;
    }
    matchesBlock(note) {
      const block = this.blocks[note.blockId];
      return !!block && block.chapterId === note.chapterId && block.kind === note.kind &&
        typeof block.text === 'string' && note.end <= block.text.length && block.text.slice(note.start, note.end) === note.quote;
    }

    parseEnvelope(raw) {
      if (typeof raw !== 'string' || byteLength(raw) > MAX_IMPORT) throw new Error('notes file exceeds 5 MB or is not text');
      const data = JSON.parse(raw);
      if (!object(data) || ![1, 2].includes(data.schema) || data.docId !== this.docId || !Array.isArray(data.notes) || data.notes.length > MAX_NOTES) {
        throw Object.assign(new Error('Esquema o documento incompatible. No se ha modificado ninguna nota; conserva el JSON original.'), {code: 'incompatible'});
      }
      if (data.schema === 1 && data.notes.some(note => object(note) && Object.hasOwn(note, 'anchor'))) throw new Error('Segmented anchors require schema2');
      return data;
    }
    parse(raw) { return this.parseEnvelope(raw).notes; }

    load() {
      let raw;
      try { raw = this.storage ? this.storage.getItem(this.key) : null; }
      catch (error) {
        this.readOnly = true; this.status = 'unavailable'; this.warn('Notes storage could not be read; export any new notes before leaving.');
        return this.list();
      }
      this.loadedRaw = raw;
      if (raw === null) return this.list();
      try {
        const data = this.parseEnvelope(raw), notes = data.notes;
        const ids = new Set();
        for (const note of notes) {
          const reason = this.validate(note);
          if (reason || ids.has(note.id)) throw new Error(reason || 'duplicate note ID');
          ids.add(note.id);
        }
        this.notes = notes;
        this.schema = data.schema;
      } catch (error) {
        this.recoveryRaw = raw;
        this.readOnly = true;
        this.status = error.code === 'incompatible' ? 'incompatible' : 'corrupt';
        this.warn('Stored notes could not be validated. Original bytes are preserved for recovery; saving is disabled.');
      }
      return this.list();
    }

    list() { return this.notes.map(note => ({...copyNote(note), legacy: note.version !== this.version})); }
    rawRecovery() { return this.recoveryRaw ?? this.upgradeRaw; }

    save() {
      if (this.readOnly) return false;
      if (!this.storage) { this.dirty = true; this.status = 'unavailable'; this.warn('Notes storage is unavailable; export your notes.'); return false; }
      try {
        const current = this.storage.getItem(this.key);
        if (current !== this.loadedRaw) {
          this.readOnly = true; this.dirty = true; this.status = 'conflict';
          this.warn('Notes changed in another tab. Local changes remain in memory; export them before reloading.');
          return false;
        }
        const raw = JSON.stringify(this.envelope());
        if (byteLength(raw) > MAX_IMPORT) throw new Error('notes storage limit exceeded');
        this.storage.setItem(this.key, raw);
        if (this.schema === 1 && this.envelope().schema === 2) { this.upgradeRaw = this.loadedRaw; this.upgraded = true; }
        this.schema = this.envelope().schema;
        this.loadedRaw = raw;
        this.dirty = false;
        this.status = 'ready';
        return true;
      } catch (error) {
        this.dirty = true; this.status = 'save-failed';
        this.warn('Notes could not be saved. They remain in memory; export them before leaving.');
        return false;
      }
    }
    retrySave() { return this.save(); }

    create(input) {
      if (this.blocked) throw new Error('Datos dañados o incompatibles: exporta el original y recupera fuera del lector.');
      if (this.notes.length >= MAX_NOTES) throw new Error('note limit reached');
      const now = new Date().toISOString();
      const note = {id: uuid(), docId: this.docId, version: this.version,
        scope: input.scope, chapterId: input.chapterId ?? null, blockId: input.blockId ?? null,
        kind: input.kind ?? null, quote: input.quote ?? '', start: input.start ?? null, end: input.end ?? null,
        comment: input.comment, createdAt: now, updatedAt: now};
      if (Object.hasOwn(input, 'anchor')) note.anchor = input.anchor;
      const reason = this.validate(note);
      if (reason) throw new Error(reason);
      if (byteLength(JSON.stringify(this.envelope([...this.notes, note]))) > MAX_IMPORT) throw new Error('notes exceed 5 MB export limit');
      this.notes.push(copyNote(note)); this.dirty = true; this.save();
      return {...copyNote(note), legacy: false};
    }
    update(id, patch) {
      const note = this.notes.find(item => item.id === id);
      if (!note) return null;
      if (!object(patch) || Object.keys(patch).some(key => key !== 'comment')) throw new Error('only comment can be updated');
      const changed = {...note, comment: patch.comment, updatedAt: new Date().toISOString()};
      const reason = this.validate(changed);
      if (reason) throw new Error(reason);
      if (byteLength(JSON.stringify(this.envelope(this.notes.map(item => item.id === id ? changed : item)))) > MAX_IMPORT) {
        throw new Error('notes exceed 5 MB export limit');
      }
      Object.assign(note, changed); this.dirty = true; this.save();
      return {...copyNote(note), legacy: note.version !== this.version};
    }
    remove(id) {
      const index = this.notes.findIndex(note => note.id === id);
      if (index < 0) return false;
      this.notes.splice(index, 1); this.dirty = true; this.save();
      return true;
    }

    exportJson() { return JSON.stringify(this.envelope()); }
    markdownPassages(note, chapterTitles) {
      if (note.anchor) return NotesStore.selectionParts(note).map(part => {
        const title = chapterTitles[part.chapterId];
        return 'Passage: ' + (title ? printable(title) + ' · ' : '') + printable(NotesStore.passage(part));
      });
      if (note.scope !== 'selection') return [];
      const label = note.version === this.version ? this.blocks[note.blockId]?.label : null;
      return ['Passage: ' + (label ? printable(label) + ' · ' : '') + printable(note.blockId) + ' · offsets ' + note.start + '–' + note.end];
    }
    exportMarkdown({title = this.docId, chapterTitles = {}} = {}) {
      const lines = ['# Notes: ' + printable(title), '', 'Document: ' + printable(this.docId), 'Current version: ' + printable(this.version), ''];
      for (const note of this.notes) {
        const chapter = note.chapterId ? ' · ' + printable(chapterTitles[note.chapterId] || note.chapterId) : '';
        lines.push('## ' + note.scope + chapter, '', 'Version: ' + printable(note.version) + (note.version !== this.version ? ' (legacy)' : ''));
        if (note.kind) lines.push('Text: ' + note.kind);
        lines.push(...this.markdownPassages(note, chapterTitles));
        if (note.quote) lines.push('', '> ' + escapeQuote(note.quote).split('\n').join('\n> '));
        lines.push('', printable(note.comment), '');
      }
      return lines.join('\n');
    }
    importJson(raw) {
      if (this.blocked) throw new Error('Datos dañados o incompatibles: importación bloqueada; exporta el original.');
      const result = {added: 0, skipped: 0, rejected: 0, conflicts: [], errors: []};
      let rows;
      try { rows = this.parse(raw); }
      catch (error) { result.errors.push(error.message); return result; }
      let exportBytes = byteLength(JSON.stringify(this.envelope()));
      for (const [index, note] of rows.entries()) {
        const reason = this.validate(note);
        if (reason) { result.rejected++; result.errors.push('Note ' + (index + 1) + ': ' + reason); continue; }
        const byId = this.notes.find(item => item.id === note.id);
        if (byId) {
          if (sameContent(byId, note)) result.skipped++;
          else { result.rejected++; result.conflicts.push({index: index + 1, id: note.id, incoming: copyNote(note)}); }
          continue;
        }
        if (this.notes.some(item => sameContent(item, note))) { result.skipped++; continue; }
        if (this.notes.length >= MAX_NOTES) { result.rejected++; result.errors.push('Note limit reached'); continue; }
        const additionBytes = byteLength(JSON.stringify(note)) + (this.notes.length ? 1 : 0);
        if (exportBytes + additionBytes > MAX_IMPORT) { result.rejected++; result.errors.push('Note ' + (index + 1) + ': notes exceed 5 MB export limit'); continue; }
        this.notes.push(copyNote(note)); result.added++;
        exportBytes += additionBytes;
      }
      if (result.added) { this.dirty = true; this.save(); }
      return result;
    }
  }
  return NotesStore;
});
