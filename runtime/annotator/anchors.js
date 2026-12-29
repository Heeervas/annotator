const keyAttributes = ['data-ann-anchor', 'id', 'data-block-id', 'data-artifact-source', 'name'];
const stageSelector = '[data-variant-stage]';
const skip = 'script,style,noscript,[data-ann-ui],[data-ann-ignore]';
const selectable = 'button,input,a,select,textarea,img,p,li,h1,h2,h3,h4,label,figure,svg,canvas,[role],[data-ann-anchor]';

function isBox(box) {
  return object(box) && [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0;
}

function validateArea(target) {
  check(isBox(target.rect) && Array.isArray(target.boxes));
  check(target.boxes.length === target.elements.length && target.boxes.every(isBox));
}

function validateAddress(address) {
  check(object(address) && text(address.tag) && typeof address.sample === 'string');
  check(Array.isArray(address.path) && address.path.every(n => Number.isSafeInteger(n) && n >= 0));
  check(address.attr === null || (keyAttributes.includes(address.attr) && text(address.key, 1000)));
}

function validateSelection(target) {
  check(object(target.selection) && target.selection.scope === 'selection');
  const validator = new NotesStore({docId: 'selection', version: 'current', blocks: {}, chapterIds: [], storage: null});
  const row = {...target.selection, id: 'check', docId: 'selection', version: 'saved',
    createdAt: '2026-01-01', updatedAt: '2026-01-01', comment: 'check'};
  check(!validator.validate(row));
  if (!target.elements.length) { return; }
  check(Array.isArray(target.leaves) && target.leaves.length === target.elements.length);
  check(target.leaves.every(index => Number.isSafeInteger(index) && index >= 0));
  for (const part of NotesStore.selectionParts(target.selection)) {
    check(part.rootType === 'source' && /^\d+$/.test(part.rootId) && Number(part.rootId) < target.leaves.length);
  }
}

function validatePosition(target) {
  const {geometry, stage} = target;
  check(object(geometry) && [geometry.width, geometry.height, geometry.scrollX, geometry.scrollY].every(Number.isFinite));
  if (stage != null) { check(text(stage.componentId) && text(stage.variantId)); }
}

function validateTarget(target) {
  check(object(target) && ['element', 'multiple', 'area', 'text', 'document', 'chapter'].includes(target.kind));
  check(object(target.context) && Array.isArray(target.elements));
  validatePosition(target);
  target.elements.forEach(validateAddress);
  if (target.frame) { validateAddress(target.frame); }
  if (target.kind === 'area') { validateArea(target); }
  if (target.kind === 'chapter') { check(text(target.chapterId)); }
  if (target.kind === 'text') {
    validateSelection(target);
  } else if (!['document', 'chapter'].includes(target.kind)) {
    check(target.elements.length > 0);
  }
}

function stageInfo(stage) {
  if (!stage) { return null; }
  const {componentId, variantId} = stage.dataset;
  return {componentId, variantId};
}

function contextOf(options) {
  const context = {...options.getContext?.()};
  if (options.report) { context.version = options.report.version; }
  return copy(context);
}

function geometry(win) {
  return {width: win.innerWidth, height: win.innerHeight, scrollX: win.scrollX, scrollY: win.scrollY};
}

function sample(el) {
  const path = name => el.getAttribute(name)?.split(/[?#]/, 1)[0];
  return json([el.textContent, el.getAttribute('aria-label'), el.getAttribute('role'), el.getAttribute('type'),
    el.getAttribute('alt'), path('href'), path('src')]);
}

function addressOf(el, root) {
  const path = [], peers = [];
  let attr = null, key = null;
  for (let node = el; node !== root; node = node.parentElement) {
    check(node?.parentElement && !node.matches(skip));
    attr = keyAttributes.find(name => node.getAttribute(name)) || null;
    if (attr) {
      key = node.getAttribute(attr);
      break;
    }
    const siblings = Array.from(node.parentElement.children).filter(el => !el.matches(skip));
    path.unshift(siblings.indexOf(node));
    peers.unshift([node.localName, siblings.length]);
  }
  const address = {attr, key, path, peers, tag: el.localName, sample: sample(el)};
  if (path.length) { bindings.set(address, el); }
  return address;
}

function unique(nodes) {
  check(nodes.length === 1, 'Destino ausente o ambiguo.');
  return nodes[0];
}

function visible(node) {
  return node.getClientRects().length && node.checkVisibility?.({visibilityProperty: true, opacityProperty: true}) !== false;
}

// A structural address without a stable key must not jump to a replacement
// node while the document remains alive, even if its text is indistinguishable.
const bindings = new WeakMap();
function copyBindings(from, to) {
  const retain = (source, destination) => {
    if (bindings.has(source)) { bindings.set(destination, bindings.get(source)); }
  };
  retain(from.frame, to.frame);
  from.elements.forEach((source, i) => retain(source, to.elements[i]));
}

function bindAnonymous(address, node, ancestor, registry) {
  if (!address.path.length) { return; }
  const previous = bindings.get(address);
  if (previous === node) { return; }
  if (previous?.ownerDocument === node.ownerDocument) {
    // Only a canonical reader source can attest a deliberate re-render.
    const rootType = address.attr === 'data-artifact-source' ? 'source' : 'block';
    check(['data-artifact-source', 'data-block-id'].includes(address.attr));
    const source = registry?.lookup({rootType, rootId: address.key});
    check(source && source.text === ancestor.textContent);
  }
  if (address.attr) {
    const candidates = Array.from(ancestor.getElementsByTagName(node.localName));
    check(unique(candidates.filter(el => sample(el) === address.sample)) === node);
  }
  bindings.set(address, node);
}

function resolveAddress(root, address, registry) {
  let node = root;
  if (address.attr) {
    node = unique(Array.from(root.querySelectorAll('[' + address.attr + ']')).filter(el => el.getAttribute(address.attr) === address.key));
  }
  const ancestor = node;
  for (const index of address.path) {
    node = Array.from(node.children).filter(el => !el.matches(skip))[index];
  }
  check(node?.localName === address.tag && sample(node) === address.sample && !node.closest(skip));
  check(same(addressOf(node, root), address) && visible(node));
  bindAnonymous(address, node, ancestor, registry);
  return node;
}

// Bind to the actual child document, not the iframe's (possibly unchanged)
// src. Never put its URL, parameters or inline markup in an annotation.
const frameKeys = new WeakMap();
function frameIdentity(doc, refresh) {
  let source = doc.URL;
  if (source.startsWith('about:srcdoc')) {
    const markup = doc.defaultView.frameElement?.getAttribute('srcdoc');
    if (!markup) { return null; }
    source = json([source, markup]);
  } else if (!/^(https?|file):/.test(source)) { return null; }
  const previous = frameKeys.get(doc);
  if (previous?.source === source) { return previous.value; }
  if (!refresh || !host.crypto?.subtle || source.length > LIMIT) { return null; }
  const current = {source, value: null};
  frameKeys.set(doc, current);
  host.crypto.subtle.digest('SHA-256', new TextEncoder().encode(source)).then(bytes => {
    if (frameKeys.get(doc) !== current) { return; }
    current.value = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
    refresh();
  }, () => { /* Unavailable identity stays unresolved. */ });
  return null;
}

function surfaceFor(options, doc, el) {
  const frame = doc === host.document ? null : doc.defaultView.frameElement;
  const stage = (frame || el).closest(stageSelector);
  if (options.lab) { check(stage, 'Elige una variante.'); }
  let root = stage || options.content || host.document.body;
  const frameAddress = frame && addressOf(frame, root);
  if (frame) { root = doc.body; }
  check(root.contains(el) && !el.closest(skip), 'Fuera del contenido anotable.');
  const target = {context: contextOf(options), stage: stageInfo(stage), frame: frameAddress,
    geometry: geometry(doc.defaultView), elements: []};
  if (frame) { target.frameDocument = frameIdentity(doc); }
  return {root, target};
}

function areaElements(root, first, rect) {
  const nodes = first === root ? [] : [first];
  for (const node of root.querySelectorAll(selectable)) {
    if (node === first || node.closest(skip) || !visible(node)) { continue; }
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height || box.left >= rect.x + rect.width || box.top >= rect.y + rect.height) { continue; }
    if (box.right > rect.x && box.bottom > rect.y) { nodes.push(node); }
  }
  return nodes;
}

function elementTarget(options, el, kind, rect) {
  const {target, root} = surfaceFor(options, el.ownerDocument, el);
  target.kind = kind;
  const nodes = rect ? areaElements(root, el, rect) : [el];
  check(nodes.length, 'El área no contiene destinos verificables.');
  target.elements = nodes.map(node => addressOf(node, root));
  if (rect) {
    target.rect = rect;
    target.boxes = nodes.map(node => node.getBoundingClientRect().toJSON());
  }
  return target;
}

// Register only selected text leaves. The root address and text offset identify
// repeated passages without searching for the first matching quote after reflow.
function localRegistry(root, target) {
  const sources = new Map();
  return {
    find(node) {
      const parent = node.parentElement;
      const rootId = String(sources.size);
      const address = addressOf(parent, root);
      target.elements.push(address);
      const item = {node, text: node.data, rootId, rootType: 'source', chapterId: null, kind: 'original'};
      sources.set(rootId, item);
      target.leaves.push(Array.prototype.indexOf.call(parent.childNodes, node));
      return item;
    },
    lookup: part => sources.get(part.rootId)
  };
}

function textTarget(options, doc) {
  const selection = doc.defaultView.getSelection();
  check(selection?.rangeCount && !selection.isCollapsed, 'Selecciona un pasaje primero.');
  const start = selection.getRangeAt(0).startContainer;
  const {target, root} = surfaceFor(options, doc, start.nodeType === 1 ? start : start.parentElement);
  target.kind = 'text';
  target.leaves = [];
  const registry = !target.frame && options.textRegistry || localRegistry(root, target);
  target.selection = S.selectionAnchor(root, options.report?.blocks || {}, registry);
  check(target.selection, 'La cita debe estar dentro de una misma vista.');
  return target;
}

function textRanges(options, root, target, elements) {
  const registry = !target.frame && options.textRegistry;
  const parts = NotesStore.selectionParts(target.selection);
  return parts.map(part => {
    let node;
    if (registry) {
      node = registry.nodeFor(part, root);
      check(node && root.contains(node) && registry.lookup(part)?.text === node.textContent);
    } else {
      node = elements[part.rootId].childNodes[target.leaves[part.rootId]];
    }
    const range = S.rangeFor(node, part.start, part.end);
    check(range && range.toString() === part.quote && S.rangeVisible(node, range));
    return range;
  });
}

function areaBox(target, elements) {
  const current = elements.map(el => el.getBoundingClientRect());
  const dx = current[0].x - target.boxes[0].x, dy = current[0].y - target.boxes[0].y;
  for (const [i, old] of target.boxes.entries()) {
    const box = current[i];
    check(box.x === old.x + dx && box.y === old.y + dy && box.width === old.width && box.height === old.height);
  }
  return {...target.rect, x: target.rect.x + dx, y: target.rect.y + dy};
}

function resolveTarget(options, target) {
  try {
    check(same(target.context, contextOf(options)));
    if (target.kind === 'chapter') { check(options.report?.chapters.some(item => item.id === target.chapterId)); }
    let root = options.content || host.document.body;
    if (target.stage) {
      root = unique(Array.from(host.document.querySelectorAll(stageSelector)).filter(el => same(stageInfo(el), target.stage)));
    }
    if (target.frame) {
      const doc = resolveAddress(root, target.frame).contentDocument;
      check(target.frameDocument && target.frameDocument === frameIdentity(doc));
      root = doc.body;
    }
    const registry = !target.frame && options.textRegistry;
    const elements = target.elements.map(address => resolveAddress(root, address, registry));
    if (target.kind === 'text') {
      const ranges = textRanges(options, root, target, elements);
      return {root, ranges, boxes: ranges.flatMap(range => Array.from(range.getClientRects()))};
    }
    const boxes = elements.map(el => el.getBoundingClientRect());
    if (target.kind === 'area') { boxes.unshift(areaBox(target, elements)); }
    return {root, elements, boxes};
  } catch { return null; }
}
