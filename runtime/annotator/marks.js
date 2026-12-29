/*! Toolbar, composer, markers and SVG paths adapted from fitzzz/agentation-vanilla
 * https://github.com/fitzzz/agentation-vanilla/tree/855c3df
 *
 * MIT License
 *
 * Copyright (c) 2026
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
const overlays = new WeakSet();
function overlay(doc) {
  const node = doc.createElement('div');
  overlays.add(node);
  node.setAttribute('data-ann-ui', '1');
  node.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
  const shadow = node.attachShadow({mode: 'open'});
  doc.body.append(node);
  return shadow;
}

const markCSS = `
span,button{box-sizing:border-box;position:fixed;pointer-events:none}
span{border-radius:5px;outline:2px solid #0b96da;background:#0ea5e919}
.area{outline:2px dashed #7c3aed;background:#8b5cf61a}
.multiple{outline-color:#159052;background:#22c55e1c}
.text{outline:none;border-radius:2px;background:#0ea5e943}
button{pointer-events:auto;transform:translate(-50%,-50%);width:32px;height:32px;border:0;
  padding:0;background:none;color:white;cursor:pointer;display:grid;place-items:center}
button::before{content:attr(data-number);font:700 12px/20px system-ui;min-width:20px;
  background:#be470b;border:2px solid white;border-radius:20px;box-shadow:0 3px 9px #0004}
button.area,button.multiple,button.text{background:none;outline:none}
button.area::before{background:#7138cc}button.multiple::before{background:#087843}button.text::before{background:#036da9}
button:focus-visible::before{outline:3px solid #0075b7;outline-offset:1px}
@media (hover:hover) and (pointer:fine){button:hover::before{transform:scale(1.1)}}
@media (pointer:coarse){button{width:44px;height:44px}}
@media print{div{display:none!important}}
`;

function markLayer(doc, life) {
  const shadow = overlay(doc);
  shadow.host.style.setProperty('z-index', '2147483646', 'important');
  const marks = doc.createElement('div');
  const pins = doc.createElement('div');
  const style = doc.createElement('style');
  style.textContent = markCSS;
  shadow.append(style, marks, pins);
  life.own(protectInput(shadow));
  life.own(() => shadow.host.remove());
  function draw(boxes, kind) {
    marks.replaceChildren();
    for (const rect of kind === 'area' ? boxes.slice(0, 1) : boxes) {
      const mark = doc.createElement('span');
      mark.className = kind;
      Object.assign(mark.style, {left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px'});
      marks.append(mark);
    }
  }
  return {node: shadow.host, marks, draw, pins, buttons: new Map()};
}

function onScreen(box, win) {
  return box.width && box.height && box.x < win.innerWidth && box.x + box.width > 0 &&
    box.y < win.innerHeight && box.y + box.height > 0;
}

function pinBox(result, kind) {
  const doc = result.root.ownerDocument;
  const boxes = kind === 'area' ? result.boxes.slice(0, 1) : result.boxes;
  for (const [i, box] of boxes.entries()) {
    if (!onScreen(box, doc.defaultView)) { continue; }
    if (kind === 'area') { return {box}; }
    const x = box.x + box.width / 2;
    const y = Math.max(0, box.y) + Math.min(box.height / 2, 8);
    // Only skip our own shadows. The lab also marks its controls data-ann-ui.
    const hit = doc.elementsFromPoint(x, y).find(node => !overlays.has(node));
    if (!hit) { continue; }
    if (kind === 'text') {
      if (!result.ranges.some(range => range.intersectsNode(hit))) { continue; }
    } else if (!result.elements[i].contains(hit)) { continue; }
    const link = hit.closest('a[href]');
    return {box, link: link?.getBoundingClientRect()};
  }
}

// A visible target can still have its marker's top edge in the host toolbar.
function hostObstacles(doc) {
  const boxes = [];
  for (const node of doc.querySelectorAll('[data-ann-ui],header,nav,[role=banner],[role=toolbar]')) {
    if (overlays.has(node)) { continue; }
    const style = doc.defaultView.getComputedStyle(node);
    if (style.visibility !== 'visible') { continue; }
    if (!node.hasAttribute('data-ann-ui') && !['sticky', 'fixed'].includes(style.position)) { continue; }
    const box = node.getBoundingClientRect();
    if (onScreen(box, doc.defaultView)) { boxes.push(box); }
  }
  return boxes;
}

function editorBox(result, kind) {
  const doc = result.root.ownerDocument;
  const win = doc.defaultView;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const box of kind === 'area' ? result.boxes.slice(0, 1) : result.boxes) {
    if (!onScreen(box, win)) { continue; }
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  if (!Number.isFinite(left)) { return; }
  const box = {x: left, y: top, width: right - left, height: bottom - top};
  if (doc !== host.document) {
    const frame = win.frameElement;
    const outer = frame.getBoundingClientRect();
    box.x += outer.left + frame.clientLeft;
    box.y += outer.top + frame.clientTop;
  }
  return box;
}

function linkSpots(link, win) {
  // Leave the entire touch target outside the link, even when it wraps.
  const y = Math.max(22, Math.min(link.top, win.innerHeight - 22));
  const x = Math.max(22, Math.min(link.right, win.innerWidth - 22));
  return [{x: link.right + 24, y}, {x: link.left - 24, y},
    {x, y: link.top - 24}, {x, y: link.bottom + 24}].filter(p =>
    p.x >= 22 && p.y >= 22 && p.x <= win.innerWidth - 22 && p.y <= win.innerHeight - 22);
}

function pinSpot({box, link}, win, occupied, obstacles) {
  const x = Math.min(box.x + box.width - 4, win.innerWidth - 22);
  const y = Math.max(22, box.y);
  if (y > win.innerHeight - 12 || box.y + box.height < 12) { return; }
  const free = spot => !occupied.some(p => Math.abs(spot.x - p.x) < 44 && Math.abs(spot.y - p.y) < 44) &&
    !obstacles.some(rect => spot.x + 22 > rect.left && spot.x - 22 < rect.right &&
      spot.y + 22 > rect.top && spot.y - 22 < rect.bottom);
  if (link) { return linkSpots(link, win).find(free); }
  for (let left = x; left >= Math.max(12, box.x - 4); left -= 44) {
    const spot = {x: left, y};
    if (free(spot)) { return spot; }
  }
}

// Keep the same button through scroll and resize, including while it has keyboard focus.
function renderPins(layer, entries, edit) {
  const {buttons, pins} = layer;
  const seen = new Set(), occupied = [];
  const obstacles = entries.length ? hostObstacles(pins.ownerDocument) : [];
  for (const {note, number, anchor} of entries) {
    const spot = pinSpot(anchor, pins.ownerDocument.defaultView, occupied, obstacles);
    if (!spot) { continue; }
    occupied.push(spot);
    seen.add(note);
    let button = buttons.get(note);
    if (!button) {
      button = pins.ownerDocument.createElement('button');
      button.type = 'button';
      button.className = note.target.kind;
      button.onclick = () => edit(note);
      buttons.set(note, button);
      pins.append(button);
    }
    button.setAttribute('aria-label', 'Editar nota ' + number);
    button.setAttribute('data-number', number);
    Object.assign(button.style, {left: spot.x + 'px', top: spot.y + 'px'});
  }
  for (const [note, button] of buttons) {
    if (seen.has(note)) { continue; }
    buttons.delete(note);
    button.remove();
  }
}
