function download(life, name, data, mime = 'application/json') {
  const link = element('a');
  const url = URL.createObjectURL(new Blob([data], {type: mime}));
  const release = life.own(() => URL.revokeObjectURL(url));
  life.delay(release, 30000);
  link.download = name;
  link.href = url;
  link.click();
}

function markdown(title, rows) {
  // Literal code blocks, not active Markdown links or embedded HTML.
  const lines = ['# ' + title];
  for (const row of rows) {
    lines.push('', ...Object.values(row).flatMap(value => String(value).split(/\r\n?|\n/).map(line => '    ' + line)));
  }
  return lines.join('\n');
}

function describe(target, options) {
  const {stage, context, selection} = target;
  if (stage) { return [stage.componentId, stage.variantId, context.theme, context.viewport].join(' · '); }
  if (!options.report) { return ''; }
  const {report} = options;
  const chapters = selection ? NotesStore.selectionParts(selection).map(part => part.chapterId) : [target.chapterId];
  const names = [...new Set(chapters)].map(id => report.chapters.find(c => c.id === id)?.title || id || report.title);
  if (context.version !== report.version) { names.push('Versión antigua'); }
  return names.join(' / ');
}

function privateMarkdown(store) {
  const rows = store.list().map(({id, comment, target}) => ({id, kind: modes[target.kind],
    context: json(target.context), stage: json(target.stage || ''), chapter: target.chapterId || '',
    passages: target.selection ? NotesStore.selectionParts(target.selection).map(NotesStore.passage).join('\n') : '',
    quote: target.selection?.quote || '', comment}));
  for (const {format, group, key, original, comment} of store.rows) {
    const passages = format === 'reader' ? NotesStore.selectionParts(original).map(NotesStore.passage).join('\n') : '';
    rows.push({format, group, key, id: original.id, version: original.version || '', passages, quote: original.quote || '', comment});
  }
  const draft = store.draft();
  if (draft) { rows.push({kind: 'Borrador', comment: draft.comment}); }
  return markdown('Notas privadas · para restaurar usa JSON', [{scope: json(store.state.scope)}, ...rows]);
}

function publicLabel(value) {
  return text(value, 300) && !/[?#/\\:\r\n]/.test(value) ? value : '';
}

function reportPin(note, options) {
  const {kind, stage, context} = note.target;
  if (stage && (!publicLabel(stage.componentId) || !publicLabel(stage.variantId))) { return null; }
  const pin = {kind, comment: note.comment};
  if (stage) {
    pin.componentId = stage.componentId;
    pin.variantId = stage.variantId;
    pin.variantName = stage.variantId;
    pin.theme = publicLabel(context.theme);
    pin.viewport = publicLabel(context.viewport);
  }
  if (stage && options.isVariant) {
    if (!options.isVariant(stage.componentId, stage.variantId)) { return null; }
    pin.variantName = publicLabel(options.variantName?.(stage.componentId, stage.variantId)) || stage.variantId;
    const mountedStage = Array.from(host.document.querySelectorAll(stageSelector)).some(el => same(stageInfo(el), stage));
    if (!mountedStage && !note.target.frame) { return pin; }
  }
  return resolveTarget(options, note.target) ? pin : null;
}

function readerTarget(options, anchor) {
  const {scope, chapterId, version} = anchor;
  const target = {context: contextOf(options), geometry: geometry(host), elements: [], kind: scope};
  if (version) { target.context.version = version; }
  if (scope === 'chapter') { target.chapterId = chapterId; }
  if (scope === 'selection') {
    const {blockId, kind, quote, start, end} = anchor;
    target.kind = 'text';
    target.selection = {scope, chapterId, blockId, kind, quote, start, end};
    if (anchor.anchor) { target.selection.anchor = anchor.anchor; }
  }
  return target;
}

function revealReader(options, target) {
  if (!same(target.context, contextOf(options))) { return false; }
  const nav = options.navigation;
  if (!nav) { return true; }
  if (target.kind === 'document') { nav.home(); }
  if (target.kind === 'chapter') {
    if (!resolveTarget(options, target)) { return false; }
    nav.chapter(target.chapterId);
  }
  if (target.kind !== 'text' || !options.textRegistry || target.frame) { return true; }
  const parts = NotesStore.selectionParts(target.selection);
  const coords = parts.map(({rootType, rootId, chapterId, kind, start, end}) => ({rootType, rootId, chapterId, kind, start, end}));
  return nav.revealSelection(coords);
}

function fileControl(app) {
  const file = element('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.setAttribute('aria-label', 'Importar JSON');
  const format = element('select');
  format.setAttribute('aria-label', 'Formato de origen');
  for (const [value, name] of Object.entries({backup: 'Copia privada', reader: 'Lector', lab: 'Lab', vanilla: 'Vanilla'})) {
    const option = element('option', name);
    option.value = value;
    format.append(option);
  }
  const key = element('input');
  key.placeholder = 'Clave de origen';
  key.setAttribute('aria-label', key.placeholder);
  key.hidden = true;
  format.onchange = () => { key.hidden = format.value === 'backup'; };
  file.onchange = async () => {
    const selected = file.files[0], type = format.value, source = key.value;
    file.value = '';
    if (!selected) { return; }
    try {
      check(selected.size <= LIMIT, 'Máximo 5 MiB.');
      const raw = new TextDecoder('utf-8', {fatal: true}).decode(await selected.arrayBuffer());
      if (app.dead) { return; }
      if (type === 'backup') { await app.store.restore(raw); }
      else { await app.store.importLegacy(type, source, raw); }
      if (!app.dead) {
        app.list();
        app.ui.message.textContent = 'Importación procesada. Revisa las notas y el estado local.';
      }
    } catch { app.ui.error(Error('Formato, límite o identidad en conflicto. Conserva ambos archivos.')); }
  };
  const group = element('details');
  group.append(element('summary', 'Restaurar o importar'), format, key, file);
  return group;
}

function transfers(app) {
  const {ui, store, life} = app;
  const group = element('details');
  const save = (label, name, read, type) => ui.button(label, () => download(life, name, read(), type));
  group.append(element('summary', 'Copias privadas e informe'), element('small', 'Privado · el JSON incluye originales y borrador.'),
    ui.row(save('Copia JSON', 'private.json', () => store.backup()),
      save('Notas MD', 'private.md', () => privateMarkdown(store), 'text/markdown')));
  if (app.options.report) {
    group.append(ui.button('Copiar Markdown privado', async () => {
      const raw = privateMarkdown(store);
      try {
        await host.navigator.clipboard.writeText(raw);
        if (!app.dead) { ui.message.textContent = 'Notas privadas copiadas.'; }
      } catch {
        if (app.dead || !group.isConnected) { return; }
        const field = group.querySelector('textarea') || element('textarea');
        field.readOnly = true;
        field.setAttribute('aria-label', 'Markdown privado para copiar');
        field.value = raw;
        group.append(field);
        field.select();
        ui.message.textContent = 'Portapapeles no disponible. Copia manualmente el texto privado seleccionado.';
      }
    }));
  }
  if (store.recovery() !== null) {
    group.append(save('Original bloqueado', 'original.txt', () => store.recovery(), 'text/plain'));
  }
  for (const [i, raw] of app.unread.entries()) {
    group.append(save('Recuperar original ' + (i + 1), 'legacy.txt', () => raw, 'text/plain'));
  }
  group.append(element('small', 'Informe · solo decisiones y comentarios autorizados en esta sesión.'),
    ui.row(save('Informe JSON', 'report.json', () => json(app.report())),
      save('Informe MD', 'report.md', () => app.toMarkdown(), 'text/markdown'),
      ui.button('Copiar informe', () => app.copyReport())));
  return group;
}

function checkLength(comment) {
  check(comment.length <= 100000, 'Máximo 100.000 caracteres. Acorta el comentario para guardar los cambios.');
}

class Controller {
  constructor(options, life) {
    this.options = options;
    this.life = life;
    this.store = new Archive(options);
    this.unread = [];
    this.shared = new Map();
    this.visible = new Map();
    this.ui = new Surface(life, options.lab);
    if (options.onPanel) { this.ui.navigation = options.navigation; }
    this.ui.onPanel = options.onPanel;
    this.ui.describe = target => describe(target, options);
    this.ui.caption = target => {
      if (target.kind !== 'element') { return modes[target.kind]; }
      const caption = resolveTarget(options, target)?.elements[0].innerText?.trim();
      return caption && caption.length <= 40 ? caption : modes.element;
    };
    this.retry = this.ui.button('Reintentar', () => this.track(this.store.flush()));
    this.retry.className = 'retry';
    this.ui.status.after(this.retry);
    this.ui.begin = mode => this.begin(mode);
    this.ui.list = () => this.list();
    this.ui.menu = () => this.menu();
    this.ui.close = () => this.close();
    this.ui.refresh = () => this.schedule();
    this.picker = new Picker(options, this.ui, target => this.start(target), () => this.close());
    life.own(() => this.picker.destroy());
    life.own(() => { this.dead = true; });
    life.listen(host.document, 'load', e => {
      if (e.target?.localName === 'iframe') { this.schedule(); }
    }, true);
    life.listen(host, 'storage', e => {
      if (e.key === this.store.key || e.key === null) {
        this.store.checkVersion();
        this.status();
      }
    });
    life.listen(host, 'beforeunload', e => {
      if (this.store.changed || this.unsaved) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    for (const source of options.legacy || []) { this.readLegacy(source); }
    this.refresh();
    this.close();
  }

  readLegacy({format, key}) {
    let raw;
    try {
      raw = this.store.storage?.getItem(key);
      if (raw != null) { this.track(this.store.importLegacy(format, key, raw)); }
    } catch {
      this.unread.push(raw ?? '');
    }
  }

  status() {
    if (this.dead) { return; }
    const {ui, store} = this;
    const alert = this.unread.length || !['ready', 'pending'].includes(store.status);
    const format = this.options.report ? ' Formato Annotator: las copias HTML antiguas no pueden leerlo. Los originales se conservan.' : '';
    const extra = this.unread.length ? ' Original en conflicto o no válido. Revisa las copias privadas.' : '';
    this.retry.hidden = !ui.opened() || store.status !== 'failed';
    ui.status.className = alert ? 'warning' : '';
    ui.status.hidden = !ui.opened() || (!alert && !(ui.view === 'list' && format));
    ui.status.textContent = ui.status.hidden ? '' : store.warning + extra + format;
    const number = store.state.notes.length + store.rows.length;
    this.options.onCount?.(number, !!alert, !!store.state.draft);
    ui.indicate(number, alert, !!store.state.draft);
  }

  track(promise) {
    this.status();
    promise.then(() => this.status());
    return promise;
  }

  schedule() {
    if (this.scheduled || this.dead) { return; }
    this.scheduled = true;
    this.life.frame(() => {
      this.scheduled = false;
      this.refresh();
    });
  }

  refresh() {
    this.picker.sync();
    this.picker.pins(this.store.state.notes, note => this.ui.guard(() => this.editPin(note)));
    if (this.highlight || this.picker.pending) { this.picker.show(this.highlight || this.picker.pending); }
    for (const [target, label] of this.visible) {
      label.textContent = modes[target.kind] + (resolveTarget(this.options, target) ? '' : ' · Sin localizar');
    }
  }

  reset() {
    this.highlight = null;
    this.visible.clear();
    this.picker.change(null);
  }

  canLeaveEditor() {
    if (!this.unsaved) { return true; }
    if (!host.confirm('El último cambio no cabe en el borrador. ¿Descartarlo y conservar la última versión válida?')) {
      return false;
    }
    this.unsaved = false;
    return true;
  }

  close() {
    if (!this.canLeaveEditor()) { return false; }
    this.reset();
    this.ui.screen('closed');
    this.status();
    return true;
  }

  begin(mode) {
    check(!this.store.state.draft, 'Continúa o descarta el borrador primero.');
    if (!this.canLeaveEditor()) { return; }
    this.reset();
    this.picker.change(mode);
    this.toolbar(mode);
  }

  toolbar(mode, resume) {
    this.ui.capture(mode, resume, this.store.rows.length + this.store.state.notes.length,
      () => this.picker.finish(), () => this.picker.change('endpoints'));
    this.status();
    this.refresh();
  }

  editPin(note) {
    const {notes, draft} = this.store.state;
    if (draft || !notes.includes(note) || !resolveTarget(this.options, note.target)) {
      this.unresolved();
      return;
    }
    this.open(note);
  }

  start(target) {
    const id = host.crypto.randomUUID?.() || Array.from(host.crypto.getRandomValues(new Uint32Array(4))).join('-');
    this.open({id, target, comment: ''});
  }

  open(note) {
    if (!this.canLeaveEditor()) { return; }
    try {
      this.track(this.store.edit(note));
    } catch (error) {
      const index = this.store.state.notes.indexOf(note);
      if (!(error instanceof ArchiveLimitError) || index < 0 || this.store.state.draft) { throw error; }
      this.list();
      this.ui.error(Error(`El borrador de la nota ${index + 1} superaría los 5 MiB. Guarda una copia JSON antes de liberar espacio.`));
      this.ui.message.append(this.ui.button('Borrar', () => this.remove(note), 'warn'));
      return;
    }
    this.reset();
    this.highlight = this.store.state.draft.target;
    const existing = this.store.state.notes.some(saved => saved.id === note.id);
    this.ui.editor(note, (comment, share) => this.save(note, comment, share), () => {
      this.track(this.store.edit(null));
      this.unsaved = false;
      this.menu();
    }, comment => {
      this.unsaved = true;
      checkLength(comment);
      this.track(this.store.edit({...note, comment}));
      this.unsaved = false;
    }, existing ? () => this.remove(note) : null);
    this.status();
    this.refresh();
  }

  remove(note) {
    const index = this.store.state.notes.findIndex(saved => saved.id === note.id);
    if (index < 0 || !host.confirm(`¿Borrar la nota ${index + 1}?`)) { return; }
    if (this.store.state.draft?.id === note.id) { this.store.edit(null); }
    this.track(this.store.remove(note.id));
    this.unsaved = false;
    this.shared.delete(note.id);
    this.menu();
    this.options.onPinsChange?.(this.pins().length);
  }

  save(note, comment, share) {
    checkLength(comment);
    check(comment.trim(), 'Escribe un comentario.');
    this.store.edit({...note, comment});
    const result = this.track(this.store.commit());
    this.unsaved = false;
    if (share) { this.shared.set(note.id, json({...note, comment})); }
    else { this.shared.delete(note.id); }
    this.menu();
    this.options.onPinsChange?.(this.pins().length);
    result.then(saved => {
      if (!this.dead && saved) { this.options.onToast?.('Guardado localmente'); }
    });
  }

  locateReader(target) {
    const {textRegistry, locateSelection} = this.options;
    if (!same(target.context, contextOf(this.options))) { return false; }
    const parts = NotesStore.selectionParts(target.selection);
    for (const part of parts) {
      const source = textRegistry.lookup(part);
      if (!source || source.chapterId !== part.chapterId || source.kind !== part.kind ||
          source.text?.slice(part.start, part.end) !== part.quote || part.end > source.text.length) { return false; }
    }
    return locateSelection(parts.map(({quote, ...coordinates}) => coordinates), !!target.selection.anchor);
  }

  locate(target) {
    if (!this.close()) { return; }
    if (target.kind === 'text' && this.options.locateSelection && !target.frame) {
      if (!this.locateReader(target)) {
        this.unresolved();
      }
      return;
    }
    const result = revealReader(this.options, target) && resolveTarget(this.options, target);
    if (!result || !this.picker.show(target)) {
      this.unresolved();
      return;
    }
    const node = result.ranges?.[0].startContainer.parentElement || result.elements?.[0];
    this.highlight = target;
    node?.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'instant'});
    this.refresh();
  }

  unresolved() {
    this.list();
    this.ui.error(Error('Sin localizar. La nota sigue disponible.'));
  }

  card(note, number) {
    const {ui} = this;
    const row = element('article');
    const content = element('div');
    const meta = element('small');
    this.visible.set(note.target, meta);
    content.append(meta);
    const description = ui.describe(note.target);
    if (description) { content.append(element('small', description)); }
    content.append(element('p', note.comment));
    if (note.target.selection) { content.append(element('blockquote', note.target.selection.quote)); }
    if (this.shared.get(note.id) === json(note)) { content.append(element('small', 'Autorizado para el informe')); }
    row.append(element('b', number), content, ui.tool('locate', 'Ir', () => this.locate(note.target)));
    if (!this.store.state.draft) { row.append(ui.tool('edit', 'Editar', () => this.open(note))); }
    return row;
  }

  legacyCard(row) {
    const card = element('article');
    card.append(element('small', row.format + ' · Original privado · Sin localizar'), element('p', row.comment));
    if (row.format === 'reader') {
      if (row.original.quote) { card.append(element('blockquote', row.original.quote)); }
      if (this.options.report && this.options.navigation) {
        const target = readerTarget(this.options, row.original);
        card.append(element('small', this.ui.describe(target)));
        this.visible.set(target, element('small'));
        card.firstChild.textContent = 'Lector · Original privado';
        card.append(this.visible.get(target));
        card.append(this.ui.button('Ir al original', () => this.locate(target)));
      }
    }
    return card;
  }

  menu() {
    if (!this.canLeaveEditor()) { return; }
    const draft = this.store.state.draft;
    if (!draft) {
      this.begin('element');
      return;
    }
    this.reset();
    this.toolbar(null, () => this.open(draft));
  }

  list() {
    if (!this.canLeaveEditor()) { return; }
    this.reset();
    const {ui, store} = this;
    const header = element('header');
    header.append(ui.tool('back', 'Volver', () => this.menu()), element('strong', 'Notas privadas'),
      ui.tool('close', 'Cerrar', () => this.close()));
    ui.screen('list', header);
    if (store.state.draft) {
      ui.body.append(ui.button('Continuar borrador', () => this.open(store.state.draft), 'main'));
    } else if (this.options.navigation) {
      const add = anchor => this.start(readerTarget(this.options, anchor));
      ui.body.append(ui.row(ui.button('Documento', () => add({scope: 'document'})),
        ui.button('Capítulo', () => add({scope: 'chapter', chapterId: this.options.navigation.current()}))));
    }
    const {notes} = store.state;
    if (!notes.length && !store.rows.length) { ui.body.append(element('small', 'Aún no hay notas.')); }
    for (let i = notes.length - 1; i >= 0; i--) { ui.body.append(this.card(notes[i], i + 1)); }
    for (const row of store.rows) { ui.body.append(this.legacyCard(row)); }
    ui.body.append(transfers(this), fileControl(this));
    this.status();
    this.refresh();
  }

  pins() {
    return this.store.state.notes.filter(note => this.shared.get(note.id) === json(note))
      .map(note => reportPin(note, this.options)).filter(Boolean);
  }

  report() {
    const decisions = this.options.decisions?.() || [];
    check(Array.isArray(decisions));
    return {decisions: decisions.map(({component, winner, comment}) => ({component: publicLabel(component),
      winner: publicLabel(winner), comment: typeof comment === 'string' ? comment : ''})), comments: this.pins()};
  }

  toMarkdown() {
    const {decisions, comments} = this.report();
    const rows = comments.map(pin => {
      const details = [modes[pin.kind]];
      if (pin.componentId) {
        details.push(pin.componentId, pin.variantName + ' (' + pin.variantId + ')', pin.theme, pin.viewport);
      }
      return {context: details.filter(Boolean).join(' · '), comment: pin.comment};
    });
    const results = decisions.map(row => ({title: [row.component, row.winner].filter(Boolean).join(' → '), comment: row.comment}));
    return markdown('Decisiones', results) + '\n\n' + markdown('Comentarios', rows);
  }

  async copyReport() {
    try {
      await host.navigator.clipboard.writeText(this.toMarkdown());
      if (!this.dead) { this.ui.message.textContent = 'Informe copiado.'; }
    } catch {
      if (!this.dead) { this.ui.error(Error('Portapapeles no disponible. Descarga el informe.')); }
    }
  }
}

const mounted = new WeakMap();
function mount(options) {
  check(!mounted.has(host.document), 'Annotator ya está activo.');
  const life = S.scope(host);
  try {
    const app = new Controller(options, life);
    mounted.set(host.document, app);
    life.own(() => mounted.delete(host.document));
    return {
      store: app.store, openNotes: () => app.menu(), closeNotes: () => app.close(),
      toggle: () => app.ui.opened() ? app.close() : app.menu(), isActive: () => app.ui.opened(),
      begin: mode => app.begin(mode), refresh: () => app.refresh(), bindFrame: frame => app.picker.bindFrame(frame),
      getPins: () => app.pins(), report: () => app.report(), toMarkdown: () => app.toMarkdown(),
      openEditor: anchor => app.ui.guard(() => {
        if (app.store.state.draft) { app.menu(); }
        else { app.start(readerTarget(options, anchor)); }
      }),
      destroy: life.destroy
    };
  } catch (error) {
    life.destroy();
    throw error;
  }
}

function createLabAnnotator(options = {}) {
  const key = options.storageKey || 'ui-battle-lab.annotations';
  return mount({documentId: key, legacy: [{format: 'lab', key}], ...options, lab: true});
}

check(!host.Annotator, 'Annotator ya está cargado.');
host.Annotator = {mount, createLabAnnotator, protectInput, openStore: options => new Archive(options)};
