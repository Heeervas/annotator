const warnings = {
  unavailable: 'Sin almacenamiento. Solo en memoria; exporta tu copia privada antes de salir.',
  corrupt: 'Datos dañados o incompatibles. Original bloqueado; descarga por separado la copia en memoria.',
  conflict: 'Conflicto con otra pestaña. Exporta tu copia en memoria antes de recargar.',
  failed: 'No se pudo guardar. Solo en memoria; exporta tu copia privada o reintenta.',
  pending: 'Guardando localmente…',
  ready: 'Datos locales de este navegador.'
};

class Archive {
  constructor(options) {
    const {storageKey = 'default', documentId, group = 'default'} = options;
    check(text(documentId) && text(storageKey, 1000) && text(group, 1000), 'Falta la identidad del documento.');
    const scope = [storageKey, documentId, group];
    this.key = 'annotator:1:' + json(scope);
    this.state = {schema: 'annotator/1', scope, notes: [], draft: null, originals: []};
    this.rows = [];
    this.last = null;
    this.status = 'ready';
    this.pending = null;
    this.changed = false;
    try {
      this.storage = options.storage === undefined ? host.localStorage : options.storage;
      if (!this.storage) { this.status = 'unavailable'; }
      else { this.last = this.storage.getItem(this.key); }
    } catch { this.status = 'unavailable'; }
    if (this.last !== null) {
      try {
        const data = parse(this.last);
        this.rows = validateState(data, scope);
        this.state = data;
      } catch { this.status = 'corrupt'; }
    }
  }

  backup() { return json(this.state); }
  legacy() { return this.rows.map(row => ({...row, original: copy(row.original)})); }
  list() { return copy(this.state.notes); }
  draft() { return copy(this.state.draft); }
  recovery() { return this.status === 'corrupt' ? this.last : null; }
  get warning() { return warnings[this.status]; }

  checkVersion() {
    if (['corrupt', 'conflict', 'unavailable'].includes(this.status)) { return false; }
    try {
      if (this.storage.getItem(this.key) === this.last) { return true; }
      this.status = 'conflict';
    } catch { this.status = 'unavailable'; }
    return false;
  }

  persist() {
    if (!this.checkVersion()) { return false; }
    try {
      const raw = this.backup();
      this.storage.setItem(this.key, raw);
      this.last = raw;
      if (!this.checkVersion()) { return false; }
      this.changed = false;
      this.status = 'ready';
      return true;
    } catch {
      this.status = 'failed';
      return false;
    }
  }

  flush() {
    if (this.pending) { return this.pending; }
    if (!this.changed || !this.checkVersion()) { return Promise.resolve(!this.changed); }
    if (!host.navigator?.locks) { return Promise.resolve(this.persist()); }
    this.status = 'pending';
    this.pending = host.navigator.locks.request(this.key, () => this.persist()).catch(() => {
      this.status = 'failed';
      return false;
    }).then(saved => {
      this.pending = null;
      // A newer edit can arrive between the lock callback and its settlement.
      if (saved && this.changed) { return this.flush(); }
      return saved;
    });
    return this.pending;
  }

  replace(next, rows = this.rows) {
    bounded(json(next));
    this.state = next;
    this.rows = rows;
    this.changed = true;
    return this.flush();
  }

  restore(raw) {
    const incoming = parse(raw);
    validateState(incoming, this.state.scope);
    const merged = mergeState(this.state, incoming);
    const rows = validateState(merged, this.state.scope);
    if (same(merged, this.state)) { return this.flush(); }
    return this.replace(merged, rows);
  }

  importLegacy(format, key, raw) {
    const incoming = {...this.state, notes: [], draft: null, originals: [{format, key, raw: bounded(raw)}]};
    return this.restore(json(incoming));
  }

  edit(draft) {
    if (draft !== null) { validateNote(draft, true); }
    check(!draft || !this.state.draft || draft.id === this.state.draft.id, 'Hay un borrador pendiente.');
    const next = copy(draft);
    if (next) {
      const saved = matchingNote(next, this.state.notes);
      const existing = this.state.draft || saved || draft;
      check(same(existing.target, next.target), 'El destino cambió. Conserva ambas versiones.');
      copyBindings(existing.target, next.target);
    }
    return this.replace({...this.state, draft: next});
  }

  commit() {
    const note = this.state.draft;
    validateNote(note);
    matchingNote(note, this.state.notes);
    const notes = this.state.notes.filter(item => item.id !== note.id);
    check(notes.length < 10000);
    return this.replace({...this.state, notes: [...notes, note], draft: null});
  }

  remove(id) {
    check(this.state.draft?.id !== id, 'Hay un borrador pendiente.');
    return this.replace({...this.state, notes: this.state.notes.filter(note => note.id !== id)});
  }
}
