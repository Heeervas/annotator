/* Shared cumulative content, selection and viewport primitives. No reader chrome. */
'use strict';
{
  const root = typeof window === 'undefined' ? globalThis : window;
  function scope(win = root) {
    const releases = new Set(); let dead = false;
    function own(cleanup) {
      let active = true;
      const release = () => { if (!active) return; active = false; releases.delete(release); cleanup(); };
      if (dead) release(); else releases.add(release);
      return release;
    }
    function schedule(fn, start, cancel) {
      let release;
      const id = start(() => { release(); if (!dead) fn(); });
      release = own(() => cancel(id));
    }
    return {
      own,
      listen(target, type, fn, options) {
        target.addEventListener(type, fn, options);
        own(() => target.removeEventListener(type, fn, options));
      },
      frame(fn) { schedule(fn, callback => win.requestAnimationFrame(callback), id => win.cancelAnimationFrame(id)); },
      delay(fn, ms) { schedule(fn, callback => win.setTimeout(callback, ms), id => win.clearTimeout(id)); },
      destroy() { if (dead) return; dead = true; Array.from(releases).reverse().forEach(fn => fn()); releases.clear(); }
    };
  }
  const levels = ['conclusion', 'key', 'full'];
  const names = { conclusion: 'Resumen', key: 'Clave', full: 'Completo' };
  function ids(chapter, level, options = {}) {
    if (!levels.includes(level)) throw Error('Nivel desconocido: ' + level);
    const result = [...chapter.levels[options.full ? 'full' : level]];
    if (options.revealed && !result.includes(options.revealed)) result.push(options.revealed);
    return result;
  }
  function depthControls({element, onChange}) {
    const life = scope(element.ownerDocument.defaultView);
    life.listen(element, 'click', e => { const b = e.target.closest('[data-level]'); if (b && element.contains(b)) onChange(b.dataset.level); });
    return { set(level) { element.querySelectorAll('[data-level]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === level))); }, destroy: life.destroy };
  }
  function rangeFor(el, start, end) {
    if (!el) return null;
    const doc = el.ownerDocument;
    if (el.nodeType === 3) { const r = doc.createRange(); r.setStart(el, start); r.setEnd(el, end); return r; }
    const walker = doc.createTreeWalker(el, 4);
    let pos = 0, node, found = false; const range = doc.createRange();
    while ((node = walker.nextNode())) {
      const next = pos + node.length;
      if (!found && start < next) { range.setStart(node, start - pos); found = true; }
      if (found && end <= next) { range.setEnd(node, end - pos); return range; }
      pos = next;
    }
    return null;
  }
  // Canonical source roots are independent of the currently mounted depth/view.
  function textRegistry(blocks) {
    const sources = Object.create(null), leaves = new WeakMap(), leafNodes = new Map();
    function add(id, node, chapterId = null, kind = 'original') {
      if (!id || id.length > 300) throw Error('Identidad de texto demasiado larga');
      const entry = {text: node.textContent, chapterId, kind};
      if (sources[id] && JSON.stringify(sources[id]) !== JSON.stringify(entry)) throw Error('Texto contextual inestable: ' + id);
      sources[id] = entry;
      if (node.nodeType === 3) { leaves.set(node, id); leafNodes.set(id, node); }
    }
    function addSources(container, chapterId = null) {
      container.querySelectorAll('[data-artifact-source]').forEach(node => {
        const chapter = node.closest('[data-flow-section]')?.dataset.flowSection ?? chapterId;
        add(node.dataset.artifactSource, node, chapter, node.dataset.artifactKind || 'original');
      });
    }
    function find(node) {
      const leaf = leaves.get(node);
      if (leaf) return {node, rootType: 'source', rootId: leaf, ...sources[leaf]};
      const el = node.parentElement?.closest('[data-block-id],[data-artifact-source]');
      if (!el) return null;
      const source = el.hasAttribute('data-artifact-source'), id = source ? el.dataset.artifactSource : el.dataset.blockId;
      const entry = source ? sources[id] : blocks[id];
      return entry ? {node: el, rootType: source ? 'source' : 'block', rootId: id, ...entry} : null;
    }
    function nodeFor(part, content) {
      if (part.rootType === 'source' && leafNodes.has(part.rootId)) return leafNodes.get(part.rootId);
      const attr = part.rootType === 'block' ? 'blockId' : 'artifactSource';
      const selector = part.rootType === 'block' ? '[data-block-id]' : '[data-artifact-source]';
      const matches = Array.from(content.querySelectorAll(selector)).filter(node => node.dataset[attr] === part.rootId);
      return matches.length === 1 ? matches[0] : null;
    }
    function lookup(part) { return (part.rootType === 'block' ? blocks : sources)[part.rootId]; }
    return {sources, add, addSources, find, nodeFor, lookup};
  }
  function sourceOwner(node, chapters) {
    let owner = null;
    for (const chapter of chapters) {
      if (!chapter.element.contains(node)) continue;
      if (owner?.element === chapter.element) throw Error('Capítulos con el mismo origen de texto');
      if (!owner || owner.element.contains(chapter.element)) owner = chapter;
    }
    return owner;
  }
  function registerUnmapped(registry, content, chapters) {
    const walker = content.ownerDocument.createTreeWalker(content, 4); let node;
    while ((node = walker.nextNode())) {
      if (!node.length || node.parentElement.closest('[data-block-id],script,style,noscript')) continue;
      const owner = sourceOwner(node, chapters), boundary = owner?.element || content, path = [];
      let current = node;
      while (current !== boundary) { path.unshift(Array.prototype.indexOf.call(current.parentNode.childNodes, current)); current = current.parentNode; }
      registry.add('dom:' + (owner ? 'c:' + owner.id : 'd') + ':' + path.join('.'), node, owner?.id ?? null);
    }
  }
  function clippedText(range, node) {
    if (!range.intersectsNode(node)) return null;
    const clip = node.ownerDocument.createRange(); clip.setStart(node, 0); clip.setEnd(node, node.length);
    if (clip.compareBoundaryPoints(0, range) < 0) clip.setStart(range.startContainer, range.startOffset);
    if (clip.compareBoundaryPoints(2, range) > 0) clip.setEnd(range.endContainer, range.endOffset);
    const start = clip.startContainer === node ? clip.startOffset : 0, end = clip.endContainer === node ? clip.endOffset : node.length;
    return end > start ? {range: clip, start, end} : null;
  }
  function hasTextRect(target) { return Array.from(target.getClientRects()).some(rect => rect.height > 0); }
  function visibleText(node, clip, win, allowFormattingWhitespace = false) {
    const parent = node.parentElement;
    if (parent.closest('script,style,noscript,[data-artifact-ignore-selection]')) return false;
    const closed = parent.closest('details:not([open])');
    if (closed && !closed.querySelector(':scope > summary')?.contains(node)) return false;
    const style = win.getComputedStyle(parent);
    if (['hidden', 'collapse'].includes(style.visibility) || style.userSelect === 'none') return false;
    if (hasTextRect(clip)) return true;
    // Collapsed HTML indentation may have no text box while representing a native
    // layout separator. CSS visibility still applies, and its parent must be rendered.
    return allowFormattingWhitespace && /^[ \t\r\n\f]+$/.test(clip.toString()) &&
      ['normal', 'nowrap', 'pre-line'].includes(style.whiteSpace) && hasTextRect(parent);
  }
  function rangeVisible(element, range) {
    const doc = element.ownerDocument, walker = doc.createTreeWalker(element, 4);
    let node = element.nodeType === 3 ? element : walker.nextNode(), selected = false;
    while (node) {
      const clip = clippedText(range, node);
      if (clip) {
        selected = true;
        if (!visibleText(node, clip.range, doc.defaultView, true)) return false;
      }
      node = walker.nextNode();
    }
    return selected && hasTextRect(range);
  }
  function canonicalOffsets(source, cache) {
    if (!source) throw Error('No se pudo validar todo el texto seleccionado. Vuelve a seleccionar el pasaje.');
    if (cache.has(source.node)) return cache.get(source.node);
    if (source.node.textContent !== source.text) throw Error('El texto seleccionado cambió; vuelve a seleccionar el pasaje.');
    const offsets = new WeakMap();
    if (source.node.nodeType === 3) offsets.set(source.node, 0);
    else {
      const walker = source.node.ownerDocument.createTreeWalker(source.node, 4); let node, offset = 0;
      while ((node = walker.nextNode())) { offsets.set(node, offset); offset += node.length; }
    }
    cache.set(source.node, offsets); return offsets;
  }
  function textParts(node, clip, source, win, cache) {
    const offset = canonicalOffsets(source, cache).get(node) + clip.start;
    const raw = node.data.slice(clip.start, clip.end), whitespace = win.getComputedStyle(node.parentElement).whiteSpace;
    const preserve = ['pre', 'pre-wrap', 'break-spaces'].includes(whitespace);
    const words = whitespace === 'pre-line' ? /[^ \t\r\f]+/g : /[^ \t\r\n\f]+/g;
    const spans = preserve ? [{index: 0, 0: raw}] : Array.from(raw.matchAll(words));
    return spans.map(span => ({rootType: source.rootType, rootId: source.rootId, chapterId: source.chapterId,
      kind: source.kind, start: offset + span.index, end: offset + span.index + span[0].length, quote: span[0]}));
  }
  function contiguousPart(previous, token, gap, registry) {
    if (!previous || previous.rootType !== token.rootType || previous.rootId !== token.rootId || previous.projection !== token.projection) return false;
    return token.start >= previous.end && registry.lookup(token).text.slice(previous.end, token.start) === gap;
  }
  function singleBlockAnchor(part, quote, registry, selection) {
    if (part.rootType !== 'block' || part.projection) return null;
    let start = part.start, end = part.end;
    if (selection.separators.some(gap => gap !== '')) {
      const node = registry.nodeFor(part, selection.content), range = selection.range;
      if (!node || !node.contains(range.startContainer) || !node.contains(range.endContainer) || range.toString() !== quote) return null;
      const before = node.ownerDocument.createRange(); before.selectNodeContents(node); before.setEnd(range.startContainer, range.startOffset);
      start = before.toString().length; end = start + quote.length;
    }
    if (registry.lookup(part).text.slice(start, end) !== quote) return null;
    return {scope: 'selection', chapterId: part.chapterId, blockId: part.rootId, kind: part.kind, quote, start, end};
  }
  function tokenPosition(text, quote, start) {
    let cursor = start;
    while (!quote.startsWith(text, cursor) && /[ \t\r\n\f]/.test(quote[cursor] || '\u0000')) cursor++;
    return quote.startsWith(text, cursor) ? cursor : null;
  }
  function alignToken(token, quote, start) {
    const exact = tokenPosition(token.quote, quote, start);
    if (exact !== null) return {token, cursor: exact};
    if (token.quote.includes('\u00a0')) {
      const native = token.quote.replace(/\u00a0/g, ' '), cursor = tokenPosition(native, quote, start);
      if (cursor !== null) return {token: {...token, projection: 'nbsp-space'}, cursor};
    }
    throw Error('La selección contiene texto no verificable; no se ha recortado. Selecciona de nuevo.');
  }
  function assembleSelection(tokens, quote, registry, range, content) {
    const parts = [], separators = []; let cursor = 0;
    for (const sourceToken of tokens) {
      const begin = cursor, aligned = alignToken(sourceToken, quote, cursor), token = aligned.token;
      // Exact source first; only the named NBSP projection may change displayed content.
      cursor = aligned.cursor;
      const gap = quote.slice(begin, cursor), previous = parts.at(-1);
      if (contiguousPart(previous, token, gap, registry)) {
        previous.end = token.end; previous.quote += gap + token.quote;
      } else { separators.push(gap); parts.push({...token}); }
      cursor += token.quote.length;
    }
    const tail = quote.slice(cursor);
    if (!parts.length || /[^ \t\r\n\f]/.test(tail)) throw Error('No se pudo conservar la selección completa; no se ha creado una cita parcial.');
    separators.push(tail);
    const single = parts.length === 1 ? singleBlockAnchor(parts[0], quote, registry, {range, content, separators}) : null;
    if (single) return single;
    return {scope: 'selection', chapterId: null, blockId: null, kind: null, start: null, end: null, quote, anchor: {type: 'segments', parts, separators}};
  }
  function selectionAnchor(content, blocks, registry = textRegistry(blocks)) {
    const doc = content.ownerDocument, win = doc.defaultView, sel = win.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!content.contains(range.startContainer) || !content.contains(range.endContainer)) return null;
    if (sel.rangeCount !== 1) throw Error('Selecciona un único pasaje continuo para comentarlo.');
    const quote = sel.toString();
    if (!quote) return null;
    if (quote.length > 100000) throw Error('La selección supera 100.000 caracteres; no se ha recortado.');
    const walker = doc.createTreeWalker(content, 4), tokens = [], offsets = new Map(); let node, characters = 0;
    while ((node = walker.nextNode())) {
      const clip = clippedText(range, node);
      if (!clip || !visibleText(node, clip.range, win)) continue;
      for (const part of textParts(node, clip, registry.find(node), win, offsets)) {
        characters += part.quote.length;
        if (characters > quote.length) throw Error('No se pudo conservar la selección visible exacta; no se ha recortado.');
        tokens.push(part);
      }
    }
    return assembleSelection(tokens, quote, registry, range, content);
  }
  function caretOffset(block, x, y) {
    const doc = block.ownerDocument; let node, offset;
    if (doc.caretPositionFromPoint) { const point = doc.caretPositionFromPoint(x, y); node = point?.offsetNode; offset = point?.offset; }
    else if (doc.caretRangeFromPoint) { const point = doc.caretRangeFromPoint(x, y); node = point?.startContainer; offset = point?.startOffset; }
    if (node?.nodeType !== 3 || !block.contains(node) || offset >= node.length) return null;
    const before = doc.createRange(); before.selectNodeContents(block); before.setEnd(node, offset);
    const line = doc.createRange(); line.setStart(node, offset); line.setEnd(node, offset + 1);
    return { offset: before.toString().length, top: line.getBoundingClientRect().top };
  }
  function position({content, boundary, currentChapter, section, isRendered = () => true}) {
    const win = content.ownerDocument.defaultView;
    function capture() {
      const edge = boundary(), chapterId = currentChapter(), parent = section(chapterId);
      const fallback = { scroll: win.scrollY, chapterId, chapterTop: parent?.getBoundingClientRect().top };
      const blocks = Array.from(content.querySelectorAll('[data-block-id]'));
      const block = blocks.find(el => { const r = el.getBoundingClientRect(); return isRendered(el) && !el.closest('details:not([open])') && r.height && r.bottom > edge && r.top < win.innerHeight - 60; });
      if (!block) return fallback;
      const rect = block.getBoundingClientRect();
      const caret = caretOffset(block, Math.min(rect.right - 4, rect.left + 20), Math.max(edge, rect.top + 3));
      return {...fallback, id: block.dataset.blockId, top: rect.top, ...caret};
    }
    function restore(anchor) {
      const el = content.querySelector('[data-block-id="' + anchor.id + '"]');
      if (el && isRendered(el)) {
        const range = anchor.offset == null ? null : rangeFor(el, anchor.offset, anchor.offset + 1);
        const top = range ? range.getBoundingClientRect().top : el.getBoundingClientRect().top;
        win.scrollTo({top: Math.max(0, win.scrollY + top - anchor.top), behavior: 'instant'}); return;
      }
      const parent = anchor.id && section(anchor.chapterId);
      if (!parent) { win.scrollTo({top: anchor.scroll, behavior: 'instant'}); return; }
      const offset = Math.min(Math.max(0, -anchor.chapterTop), Math.max(0, parent.offsetHeight - win.innerHeight / 2));
      win.scrollTo({top: Math.max(0, win.scrollY + parent.getBoundingClientRect().top + offset), behavior: 'instant'});
    }
    return {capture, restore};
  }
  function viewport(element) {
    const win = element.ownerDocument.defaultView, life = scope(win);
    function update() {
      element.style.setProperty('--visual-height', (win.visualViewport?.height || win.innerHeight) + 'px');
      element.style.setProperty('--visual-top', (win.visualViewport?.offsetTop || 0) + 'px');
    }
    life.listen(win, 'resize', update);
    if (win.visualViewport) { life.listen(win.visualViewport, 'resize', update); life.listen(win.visualViewport, 'scroll', update); }
    update(); return life;
  }
  root.ArtifactStructure = {scope, levels, names, ids, depthControls, rangeFor, rangeVisible, textRegistry, registerUnmapped, selectionAnchor, position, viewport};
}
