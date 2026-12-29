function stop(event) {
  event.stopImmediatePropagation();
  if (event.cancelable) { event.preventDefault(); }
}

function rectangle(a, b) {
  return {x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y)};
}

function appendTarget(current, next) {
  if (!current) { return next; }
  check(['stage', 'frame', 'frameDocument', 'context'].every(key => same(current[key], next[key])), 'Elige destinos en la misma vista.');
  const address = next.elements[0];
  const elements = current.elements.filter(item => !same(address, item));
  if (elements.length === current.elements.length) { elements.push(address); }
  return elements.length ? {...current, elements} : null;
}

function caret(doc, e) {
  const point = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
  const fallback = !point && doc.caretRangeFromPoint?.(e.clientX, e.clientY);
  const node = point?.offsetNode || fallback?.startContainer;
  check(node?.nodeType === 3 && !node.parentElement.closest(skip), 'Toca una línea de texto.');
  return {node, offset: point?.offset ?? fallback.startOffset};
}

class Picker {
  constructor(options, ui, onPick, cancel) {
    this.options = options;
    this.ui = ui;
    this.pick = onPick;
    this.cancel = cancel;
    this.mode = null;
    this.frames = new Map();
    this.watch(host.document);
  }

  change(mode) {
    if (this.mode === 'text' || this.mode === 'endpoints') {
      this.selectionDoc?.defaultView?.getSelection()?.removeAllRanges();
    }
    this.mode = mode;
    if (this.drag) { this.blockClick = this.drag.id; }
    this.drag = null;
    this.pending = null;
    this.selectionDoc = null;
    this.start = null;
    this.pins([]);
    this.clear();
  }

  clear() {
    for (const layer of this.frames.values()) { layer.marks.replaceChildren(); }
  }

  show(target) {
    this.clear();
    const resolved = target && resolveTarget(this.options, target);
    this.ui.position(resolved && editorBox(resolved, target.kind));
    if (!resolved) { return false; }
    const layer = this.frames.get(resolved.root.ownerDocument);
    if (!layer) { return false; }
    layer.draw(resolved.boxes, target.kind);
    return true;
  }

  pins(notes, edit) {
    const groups = new Map();
    for (const doc of this.frames.keys()) { groups.set(doc, []); }
    if (this.mode === 'element') {
      for (const [index, note] of notes.entries()) {
        const result = resolveTarget(this.options, note.target);
        if (!result) { continue; }
        const anchor = pinBox(result, note.target.kind);
        if (anchor) { groups.get(result.root.ownerDocument)?.push({note, number: index + 1, anchor}); }
      }
    }
    for (const [doc, entries] of groups) { renderPins(this.frames.get(doc), entries, edit); }
  }

  watch(doc) {
    if (this.frames.has(doc)) { return; }
    const win = doc.defaultView;
    const life = S.scope(win);
    const layer = markLayer(doc, life);
    this.frames.set(doc, layer);
    life.own(() => this.frames.delete(doc));
    const options = {capture: true, passive: false};
    for (const event of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'click', 'auxclick',
      'touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'dragstart', 'contextmenu']) {
      life.listen(win, event, e => this.handle(e, doc), options);
    }
    life.listen(win, 'blur', () => {
      if (this.drag) { this.cancelDrag(); }
    });
    life.listen(win, 'keydown', e => {
      if (e.key === 'Escape' && (this.ui.opened() || layer.marks.childElementCount)) {
        stop(e);
        this.cancel();
      } else if (this.mode && e.target !== this.ui.host && ['Enter', ' '].includes(e.key)) {
        this.handle(e, doc);
      }
    }, true);
    life.listen(doc, 'selectionchange', () => {
      if (this.mode === 'text' && !win.getSelection()?.isCollapsed) { this.selectionDoc = doc; }
    });
    for (const event of ['scroll', 'resize', 'hashchange', 'popstate']) {
      life.listen(win, event, () => {
        if (this.mode === 'element') { this.clear(); }
        this.ui.refresh();
      }, true);
    }
    const observer = new win.MutationObserver(() => this.ui.refresh());
    observer.observe(doc.body, {subtree: true, childList: true, characterData: true, attributes: true});
    life.own(() => observer.disconnect());
    layer.destroy = life.destroy;
    if (doc !== host.document) { life.listen(win, 'pagehide', life.destroy); }
  }

  bindFrame(frame) {
    if (!frame.isConnected || !frame.contentDocument?.body) { return false; }
    frameIdentity(frame.contentDocument, this.ui.refresh);
    this.watch(frame.contentDocument);
    return true;
  }

  sync() {
    if (!this.ui.host.isConnected) { host.document.body.append(this.ui.host); }
    for (const [doc, layer] of this.frames) {
      const frame = doc.defaultView?.frameElement;
      if (doc !== host.document && (!frame?.isConnected || frame.contentDocument !== doc)) { layer.destroy(); }
      else if (!layer.node.isConnected) { doc.body.append(layer.node); }
    }
    host.document.querySelectorAll('iframe').forEach(frame => this.bindFrame(frame));
  }

  destroy() {
    for (const layer of this.frames.values()) { layer.destroy(); }
  }

  outside(e, doc) {
    if (e.target === this.ui.host || e.target === this.frames.get(doc)?.node) { return true; }
    const outer = doc === host.document ? e.target : doc.defaultView.frameElement;
    if (this.options.lab && !outer?.closest?.(stageSelector)) { return true; }
    return this.options.content && !this.options.content.contains(outer);
  }

  handle(e, doc) {
    if (this.outside(e, doc)) {
      if (this.mode === 'element' && e.type === 'pointermove') { this.clear(); }
      return;
    }
    if (e.type === 'click' && this.blockClick != null && this.blockClick === e.pointerId) {
      this.blockClick = null;
      stop(e);
      return;
    }
    if (e.type === 'pointerdown') { this.blockClick = null; }
    if (!this.mode) { return; }
    if (this.mode === 'text') {
      if (e.type === 'click' || e.type === 'auxclick') { stop(e); }
      return;
    }
    if (e.type.startsWith('touch')) {
      e.stopImmediatePropagation();
      if (this.mode === 'area') { this.touch(e); }
      return;
    }
    stop(e);
    this.ui.guard(() => this.gesture(e, doc));
  }

  gesture(e, doc) {
    if (e.type === 'pointermove' && this.mode === 'element' && e.pointerType === 'mouse') {
      this.clear();
      if (e.target !== doc.body && doc.body.contains(e.target)) {
        this.frames.get(doc).draw([e.target.getBoundingClientRect()], 'element');
      }
    } else if (e.type === 'pointercancel') {
      this.cancelDrag();
    } else if (this.mode === 'area') {
      this.region(e, doc);
    } else if (this.mode === 'endpoints') {
      if (e.type === 'click') { this.endpoint(e, doc); }
    } else if (e.type === 'click' || e.type === 'keydown') {
      const target = elementTarget(this.options, e.target, this.mode);
      if (this.mode === 'element') { this.pick(target); }
      else {
        this.pending = appendTarget(this.pending, target);
        this.show(this.pending);
        this.ui.count(this.pending?.elements.length || 0);
      }
    }
  }

  endpoint(e, doc) {
    const point = caret(doc, e);
    if (!this.start) {
      this.start = {...point, value: point.node.data};
      this.ui.message.textContent = '';
      this.ui.guide('Texto · Inicio elegido. Toca el final');
      return;
    }
    const first = this.start;
    this.start = null;
    check(first.node.isConnected && first.node.ownerDocument === doc && first.node.data === first.value,
      'El inicio cambió. Vuelve a elegirlo.');
    const selection = doc.defaultView.getSelection();
    selection.setBaseAndExtent(first.node, first.offset, point.node, point.offset);
    this.selectionDoc = doc;
    this.ui.message.textContent = '';
    this.ui.guide('Texto · Revisa y confirma con ✓');
  }

  cancelDrag() {
    this.drag = null;
    this.clear();
    if (this.pending) { this.show(this.pending); }
  }

  // Leave native scrolling and zoom alone until a diagonal stroke or hold wins.
  // The first cancelable touchmove is the last chance to claim a drawing gesture.
  touch(e) {
    const start = this.drag;
    if (!start) { return; }
    if (e.touches.length > 1 || e.type === 'touchcancel') {
      this.cancelDrag();
      return;
    }
    if (e.type !== 'touchmove') { return; }
    const finger = e.touches[0];
    const vertical = Math.abs(finger.clientY - start.y) > Math.abs(finger.clientX - start.x) * 1.5;
    if (!e.cancelable || (!start.drawing && vertical && e.timeStamp - start.time < 300)) {
      this.cancelDrag();
      return;
    }
    start.drawing = true;
    e.preventDefault();
  }

  region(e, doc) {
    if (e.type === 'pointerdown' && e.button === 0 && e.isPrimary) {
      e.target.setPointerCapture(e.pointerId);
      this.drag = {x: e.clientX, y: e.clientY, el: e.target, id: e.pointerId, time: e.timeStamp};
      return;
    }
    const start = this.drag;
    if (!start || start.id !== e.pointerId) { return; }
    const rect = rectangle(start, {x: e.clientX, y: e.clientY});
    if (e.type === 'pointermove') { this.frames.get(doc).draw([rect], 'area'); }
    if (e.type !== 'pointerup') { return; }
    this.drag = null;
    this.blockClick = e.pointerId;
    this.clear();
    check(rect.width >= 5 && rect.height >= 5, 'Arrastra para delimitar el área.');
    this.pick(elementTarget(this.options, start.el, 'area', rect));
  }

  finish() {
    if (this.mode === 'text' || this.mode === 'endpoints') {
      check(!this.start, 'Falta elegir el final.');
      this.pick(textTarget(this.options, this.selectionDoc || host.document));
    }
    else {
      check(this.pending && this.show(this.pending), 'Selecciona destinos visibles en la misma vista.');
      this.pick(this.pending);
    }
  }
}
