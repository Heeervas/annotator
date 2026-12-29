// Run with an installed playwright-core, CHROME and a disposable EVIDENCE_DIR.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright-core');
const {CHROME, EVIDENCE_DIR, PYTHON = 'python3'} = process.env;
const root = path.join(__dirname, '..');
const build = (...args) => execFileSync(PYTHON, ['-B', path.join(root, 'scripts/build_annotator.py'), '-', ...args], {encoding: 'utf8'});
const source = path.join(root, 'runtime/annotator/example.html');
const review = build('--html', source, '--document', 'demo');
const bundle = build('--lab');
const url = 'https://offline.invalid/review?URL_SECRET#HASH_SECRET';
const passage = '<p>Inicio <b>de la cita</b> ' + 'sal y espuma '.repeat(35) + '</p><p>Luego  <i>otro</i> ' + 'mar azul '.repeat(40) + 'fin.</p>';
const fixture = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<style>p{white-space:pre-wrap}body{max-width:640px}iframe{display:block;width:300px;height:135px}</style>
<button id="one">Primero</button><button id="two">Segundo</button>
<iframe id="frame" srcdoc="<button id='inside'>Interior</button><div style='height:1200px'></div>"></iframe>
<main><article>${passage}</article><article id="second">${passage}</article></main>`;
const files = new Map([['/review', fixture], ['/copy', review]]);
const errors = [], requests = [];

async function context(browser, touch = false) {
  const viewport = touch ? {width: 390, height: 844} : {width: 1280, height: 800};
  const c = await browser.newContext({hasTouch: touch, isMobile: touch, viewport, serviceWorkers: 'block'});
  c.setDefaultTimeout(4000);
  await c.route('**/*', route => {
    const request = route.request(), address = new URL(request.url());
    const body = files.get(address.pathname);
    if (address.origin === 'https://offline.invalid' && body && request.isNavigationRequest()) {
      return route.fulfill({contentType: 'text/html;charset=utf-8', body, headers: {'Permissions-Policy': 'clipboard-write=()'}});
    }
    requests.push(request.resourceType());
    return route.abort();
  });
  c.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  return c;
}

function mount() {
  window.events = [];
  window.variant = 'light';
  window.options = {documentId: 'demo', group: 'test', storageKey: 'example',
    getContext: () => ({theme: variant, viewport: 'logical', extra: 'META_SECRET'}),
    decisions: () => [{component: 'Color', winner: 'Blue', private: 'DECISION_SECRET'}],
    onToast: value => events.push(value), onPinsChange: value => events.push(value)};
  window.app = Annotator.mount(options);
}

async function load(c, page = null) {
  const p = page || await c.newPage();
  if (page) { await p.reload(); }
  else { await p.goto(url); }
  await p.addScriptTag({content: bundle});
  await p.evaluate(mount);
  return p;
}

const launch = p => p.locator('#launch').click();
const press = (p, name) => p.getByRole('button', {name, exact: true}).click();
const shot = (p, name) => p.screenshot({path: path.join(EVIDENCE_DIR, name + '.png')});
const settled = p => p.waitForFunction(() => app.store.status !== 'pending');

async function drag(p, touch, start, end) {
  if (touch) {
    const s = await p.context().newCDPSession(p);
    const mid = {x: (start.x + end.x) / 2, y: (start.y + end.y) / 2};
    for (const [type, pt] of [['touchStart', start], ['touchMove', mid], ['touchMove', end], ['touchEnd', null]]) {
      await s.send('Input.dispatchTouchEvent', {type, touchPoints: pt ? [pt] : []});
    }
    await s.detach();
    return;
  }
  await p.mouse.move(start.x, start.y);
  await p.mouse.down();
  await p.mouse.move(end.x, end.y, {steps: 8});
  await p.mouse.up();
}

async function markers(browser) {
  const c = await context(browser, true), p = await load(c);
  await launch(p);
  await note(p, '#one', 'Private by default');
  const pin = p.getByRole('button', {name: 'Editar nota 1'});
  await pin.tap();
  assert.equal(await p.locator('textarea').inputValue(), 'Private by default');
  assert.equal(await p.getByRole('checkbox').isChecked(), false);
  await p.locator('textarea').fill('Revised');
  await press(p, 'Guardar');
  await settled(p);
  assert.deepEqual(await p.evaluate(() => app.store.list().map(n => n.comment)), ['Revised']);
  assert.deepEqual(await p.evaluate(() => app.getPins()), []);
  await p.emulateMedia({media: 'print'});
  assert.equal(await pin.isVisible(), false);
  await p.emulateMedia({media: 'screen'});
  await pin.waitFor();
  await p.evaluate(() => {
    variant = 'different';
    app.refresh();
  });
  assert.equal(await pin.count(), 0);
  await p.evaluate(() => {
    variant = 'light';
    app.refresh();
  });
  await pin.waitFor();
  await p.locator('#one').evaluate(el => el.after(el.cloneNode(true)));
  await pin.waitFor({state: 'detached'});
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => app.isActive()), false);
  await c.close();
}

async function wrappedLink(browser) {
  const c = await context(browser, true), p = await load(c);
  await p.locator('body').evaluate(body => {
    body.insertAdjacentHTML('afterbegin', '<p style="width:138px"><a id="route" href="#route"><strong>Ir a la siguiente parada en la orilla</strong></a></p>');
  });
  await launch(p);
  await press(p, 'Texto');
  const link = p.locator('#route');
  const lines = await link.evaluate(el => {
    getSelection().selectAllChildren(el.firstChild);
    return Array.from(el.getClientRects(), rect => rect.toJSON());
  });
  assert.ok(lines.length > 1);
  await press(p, 'Anotar');
  await p.locator('textarea').fill('Pasaje');
  await press(p, 'Guardar');
  const pin = p.getByRole('button', {name: 'Editar nota 1'});
  const b = await pin.boundingBox();
  assert.equal(b.width, 44);
  for (const line of lines) {
    assert.ok(b.x >= line.right || b.x + b.width <= line.left || b.y >= line.bottom || b.y + b.height <= line.top);
  }
  await pin.tap();
  assert.equal(await p.locator('textarea').inputValue(), 'Pasaje');
  console.log('wrapped link: text pin clear of all', lines.length, 'lines and editable');
  await c.close();
}

async function scrolling(browser) {
  const c = await context(browser, true), p = await load(c);
  await launch(p);
  await press(p, 'Área');
  await p.locator('body').evaluate(body => { body.style.minHeight = '250vh'; });
  await drag(p, true, {x: 150, y: 460}, {x: 166, y: 188});
  assert.equal(await p.locator('textarea').count(), 0, 'vertical swipe must not create an area');
  await p.waitForFunction(() => window.scrollY > 0);
  assert.equal(await p.evaluate(() => app.store.draft()), null);
  await c.close();
}

async function gesture(browser, touch) {
  const c = await context(browser, touch), p = await c.newPage();
  await p.goto('https://offline.invalid/copy');
  const click = async target => touch ? target.tap() : target.click();
  const action = name => click(p.getByRole('button', {name, exact: true}));
  const shotName = touch ? 'phone' : 'desktop';
  const start = await p.locator('#listen').boundingBox();
  await p.evaluate(() => {
    window.fired = [];
    for (const type of ['pointerdown', 'mousedown', 'click', 'touchstart']) {
      document.querySelector('#listen').addEventListener(type, () => fired.push(type));
    }
  });
  await shot(p, shotName + '-closed');
  await action('Anotar');
  assert.deepEqual(await p.locator('#listen').boundingBox(), start);
  await action('Área');
  const last = await p.locator('#west').boundingBox();
  await drag(p, touch, {x: start.x + 10, y: start.y + 10}, {x: last.x + 250, y: last.y + 18});
  const field = p.getByRole('textbox', {name: 'Comentario'});
  await field.waitFor();
  assert.equal(await field.evaluate(e => e.matches(':focus')), false);
  assert.equal(await p.locator('[data-ann-ui] span').count(), 1, 'area paints one boundary');
  await action('Guardar');
  const warning = p.locator('[data-ann-ui] #message');
  assert.match(await warning.innerText(), /Escribe un comentario\./);
  assert.doesNotMatch(await warning.innerText(), /100/);
  await field.fill('a'.repeat(100001));
  await action('Guardar');
  assert.match(await warning.innerText(), /100\.000/);
  assert.equal((await field.inputValue()).length, 100001);
  await field.fill('Nota de campo');
  assert.equal(await warning.textContent(), '');
  await shot(p, shotName + '-editor');
  await action('Guardar');
  await action('Varios');
  await click(p.locator('#listen'));
  await click(p.locator('#west'));
  await action('Anotar (2)');
  await field.fill('Dos destinos');
  await action('Guardar');
  assert.equal(await p.locator('[data-ann-ui] article').count(), 0);
  await action('Notas');
  assert.equal(await p.locator('[data-ann-ui] article').count(), 2);
  await shot(p, shotName + '-list');
  await action('Volver');
  assert.deepEqual(await p.evaluate(() => fired), []);
  const notes = await p.waitForFunction(() => {
    const data = JSON.parse(localStorage.getItem(localStorage.key(0)));
    return data?.notes.length === 2 && data.notes;
  });
  const [area, multi] = await notes.jsonValue();
  assert(area.target.rect.height > 100 && area.target.rect.width > 200);
  assert.deepEqual(area.target.elements.map(item => item.key), ['listen', 'shore', 'west']);
  assert.deepEqual(multi.target.elements.map(item => item.key), ['listen', 'west']);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const link = p.locator('#next');
  await click(link);
  await field.fill('Enlace');
  await action('Guardar');
  const mark = await p.getByRole('button', {name: 'Editar nota 3'}).boundingBox();
  const target = await link.boundingBox();
  assert.ok(mark.x >= target.x + target.width || mark.x + mark.width <= target.x ||
    mark.y + mark.height <= target.y || mark.y >= target.y + target.height, 'marker leaves the link clickable');
  await shot(p, shotName + '-link');
  await action('Área');
  await p.keyboard.press('Escape');
  await click(p.locator('#listen'));
  assert(await p.locator('#tide').isVisible());
  console.log(shotName, 'touch:', touch, area.target.rect, 'targets:', area.target.elements.length, 'multi:', multi.target.elements.length);
  await c.close();
}

async function quote(browser, touch) {
  const c = await context(browser, touch);
  let p = await load(c);
  await launch(p);
  await press(p, 'Texto');
  const points = await p.evaluate(() => {
    const second = document.querySelector('#second');
    second.scrollIntoView({block: 'start'});
    const first = second.firstChild.firstChild, last = second.lastChild.lastChild;
    function point(node, index) {
      const r = document.createRange();
      r.setStart(node, index);
      r.setEnd(node, index + 1);
      const box = r.getBoundingClientRect();
      return {x: box.x + 1, y: box.y + 6};
    }
    return [point(first, 0), point(last, last.length - 2)];
  });
  if (touch) {
    await p.getByRole('button', {name: 'Dos toques'}).tap();
    await p.getByRole('button', {name: 'Mover arriba'}).tap();
    for (const point of points) { await p.touchscreen.tap(point.x, point.y); }
  } else { await drag(p, false, ...points); }
  const literal = await p.evaluate(() => getSelection().toString());
  assert(literal.length > 700 && literal.includes('\n\nLuego  otro '));
  const done = p.getByRole('button', {name: 'Anotar', exact: true});
  if (touch) { await done.tap(); }
  else { await done.click(); }
  await p.locator('textarea').fill('Repetida');
  await press(p, 'Guardar');
  await settled(p);
  await load(c, p);
  await p.setViewportSize({width: 560, height: 750});
  await launch(p);
  const selection = await p.evaluate(() => app.store.list()[0].target.selection);
  assert.equal(selection.quote, literal);
  assert(selection.anchor.parts.length >= 5);
  await press(p, 'Notas');
  await press(p, 'Ir');
  const marked = await p.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll('[data-ann-ui]')).flatMap(el => Array.from(el.shadowRoot.querySelectorAll('span')));
    return boxes.length && boxes[0].getBoundingClientRect().top >= document.querySelector('#second').getBoundingClientRect().top;
  });
  assert.equal(marked, true);
  await p.locator('#second i').evaluate(el => { el.textContent = 'cambio'; });
  await launch(p);
  await press(p, 'Notas');
  await p.getByText('Texto · Sin localizar').waitFor();
  await press(p, 'Ir');
  assert.equal(await p.locator('[data-ann-ui] span').count(), 0);
  console.log('quote touch viewport:', touch, 'exact UTF16:', literal.length, 'fragments:', selection.anchor.parts.length);
  await c.close();
}

async function note(p, selector, comment, share = false) {
  await press(p, 'Elemento');
  await p.locator(selector).click();
  await p.locator('textarea').fill(comment);
  if (share) { await p.getByRole('checkbox').check(); }
  await press(p, 'Guardar');
  await settled(p);
}

async function download(p, name) {
  const pending = p.waitForEvent('download');
  await press(p, name);
  const result = await pending;
  return fs.readFileSync(await result.path(), 'utf8');
}

async function disclosures(p) {
  await press(p, 'Notas');
  await p.getByText('Copias privadas e informe').click();
  const contents = JSON.parse(await download(p, 'Informe JSON'));
  const md = await download(p, 'Informe MD');
  assert.deepEqual(contents, {decisions: [{component: 'Color', winner: 'Blue', comment: ''}],
    comments: [{kind: 'element', comment: 'PUBLIC'}]});
  assert.match(md, /Blue/);
  assert.match(md, /PUBLIC/);
  await press(p, 'Copiar informe');
  await p.getByText(/Portapapeles no disponible/).waitFor();
  const backup = await download(p, 'Copia JSON');
  const privateMd = await download(p, 'Notas MD');
  for (const raw of [backup, privateMd]) {
    for (const sentinel of ['NOTE_SECRET', 'DRAFT_SECRET', 'LEGACY_SECRET']) { assert(raw.includes(sentinel)); }
  }
  const sinks = await p.evaluate(() => [app.getPins(), app.report(), app.toMarkdown(), events, document.body.innerText]);
  assert.doesNotMatch(JSON.stringify(sinks) + md, /SECRET/);
  const pdf = await p.pdf({path: path.join(EVIDENCE_DIR, 'clean.pdf')});
  const print = execFileSync('pdftotext', ['-', '-'], {input: pdf, encoding: 'utf8'});
  assert.match(print, /Primero/);
  assert.doesNotMatch(print, /SECRET|Borrador|Anotar|PUBLIC/);
  return backup;
}

async function privacy(browser) {
  const c = await context(browser), p = await load(c);
  await launch(p);
  await note(p, '#one', 'NOTE_SECRET');
  await note(p, '#two', 'PUBLIC', true);
  await p.evaluate(async () => {
    const data = [{id: 'bad', feedback: '<img src=x onerror=alert()>LEGACY_SECRET', url: location.href}];
    await app.store.importLegacy('vanilla', 'vanilla', JSON.stringify(data));
  });
  await press(p, 'Elemento');
  await p.locator('#one').click();
  await p.locator('textarea').fill('DRAFT_SECRET');
  await settled(p);
  await p.keyboard.press('Escape');
  await launch(p);
  const backup = await disclosures(p);
  await load(c, p);
  assert.deepEqual(await p.evaluate(() => app.report().comments), []);
  await launch(p);
  await press(p, 'Continuar borrador');
  assert.equal(await p.locator('textarea').inputValue(), 'DRAFT_SECRET');
  assert.equal(await p.locator('textarea').evaluate(el => el.matches(':focus')), false);
  await press(p, 'Descartar');
  await press(p, 'Notas');
  await p.getByRole('button', {name: 'Editar'}).last().click();
  await p.locator('textarea').fill('Editada');
  await press(p, 'Guardar');
  await press(p, 'Notas');
  await p.getByRole('button', {name: 'Editar', exact: true}).last().click();
  p.once('dialog', d => d.accept());
  await press(p, 'Borrar');
  await settled(p);
  await load(c, p);
  assert.deepEqual(await p.evaluate(() => app.store.list().map(item => item.comment)), ['Editada']);
  assert.doesNotMatch(p.url(), /NOTE_SECRET|LEGACY_SECRET|DRAFT_SECRET/);
  await c.close();
  const fresh = await context(browser), q = await load(fresh);
  await launch(q);
  await press(q, 'Notas');
  await q.getByText('Restaurar o importar').click();
  await q.locator('input[type=file]').setInputFiles({name: 'private.json', mimeType: 'application/json', buffer: Buffer.from(backup)});
  await q.getByText(/Importación procesada/).waitFor();
  assert.equal(await q.evaluate(() => app.store.backup()), backup);
  assert.deepEqual(await q.evaluate(() => app.report().comments), []);
  assert.equal(await q.locator('[data-ann-ui] img').count(), 0);
  console.log('privacy: public JSON/MD, clipboard denied, private draft restore, edit/delete, clean PDF, raw bytes:', backup.length);
  await fresh.close();
}

async function failures(browser) {
  const c = await context(browser), a = await load(c), b = await load(c);
  await launch(a);
  await note(a, '#one', 'A');
  const saved = await a.evaluate(() => localStorage.getItem(app.store.key));
  await launch(b);
  await note(b, '#two', 'B');
  await b.getByText(/Conflicto con otra pestaña/).waitFor();
  assert.equal(await b.evaluate(() => localStorage.getItem(app.store.key)), saved);
  assert.equal(await b.evaluate(() => JSON.parse(app.store.backup()).notes[0].comment), 'B');
  await shot(b, 'conflict');
  await b.close();
  await a.evaluate(() => localStorage.setItem(app.store.key, '{broken'));
  await load(c, a);
  await launch(a);
  await note(a, '#one', 'rescue');
  await a.getByText(/Original bloqueado;/).waitFor();
  await press(a, 'Notas');
  await a.getByText('Copias privadas e informe').click();
  assert.equal(await download(a, 'Original bloqueado'), '{broken');
  assert.equal(await a.evaluate(() => localStorage.getItem(app.store.key)), '{broken');
  await c.close();
  const quota = await context(browser), q = await load(quota);
  const count = await q.evaluate(() => {
    const chunk = '0'.repeat(1024);
    let i = 0;
    try {
      while (i < 5500) { localStorage.setItem('f' + i++, chunk); }
    } catch (e) { return e.name; }
    return 'not reached';
  });
  assert.equal(count, 'QuotaExceededError');
  await launch(q);
  await note(q, '#one', 'x'.repeat(2048));
  await q.getByText(/No se pudo guardar/).waitFor();
  assert.equal(await q.evaluate(() => app.store.list()[0].comment.length), 2048);
  assert.equal(await q.evaluate(() => events.includes('Guardado localmente')), false);
  await q.evaluate(() => {
    for (let i = 0; i < 4; i++) { localStorage.removeItem('f' + i); }
  });
  await press(q, 'Reintentar');
  await settled(q);
  assert.equal(await q.evaluate(() => JSON.parse(localStorage.getItem(app.store.key)).notes[0].comment.length), 2048);
  await quota.close();
  const denied = await context(browser), d = await denied.newPage();
  await d.setContent('<button id="one">Test</button>');
  await d.addScriptTag({content: bundle});
  await d.evaluate(mount);
  await launch(d);
  await note(d, '#one', 'denied');
  await d.getByText(/Sin almacenamiento/).waitFor();
  assert.equal(await d.evaluate(() => app.store.changed), true);
  console.log('conflict, corrupt preserved, quota:', count, 'retry OK, opaque-origin denied');
  await denied.close();
}

async function lifecycle(browser) {
  const c = await context(browser), p = await load(c);
  await p.evaluate(() => {
    window.isHot = 0;
    document.addEventListener('keydown', e => { if (e.key === 'a') { isHot++; } });
    const frame = document.querySelector('#frame');
    app.bindFrame(frame);
    app.bindFrame(frame);
  });
  await launch(p);
  await press(p, 'Elemento');
  const inside = p.frameLocator('#frame').locator('#inside');
  await inside.click();
  await p.locator('textarea').pressSequentially('a');
  await press(p, 'Guardar');
  await settled(p);
  assert.equal(await p.evaluate(() => isHot), 0);
  await press(p, 'Notas');
  await press(p, 'Ir');
  const frameMarks = p.frameLocator('#frame').locator('[data-ann-ui] span');
  await frameMarks.waitFor();
  await p.evaluate(() => document.querySelector('#frame').contentWindow.scrollTo(0, 6));
  await p.setViewportSize({width: 880, height: 660});
  await p.waitForFunction(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const mark = doc.querySelector('[data-ann-ui]').shadowRoot.querySelector('span');
    return mark?.getBoundingClientRect().y === doc.querySelector('button').getBoundingClientRect().y;
  });
  const frameLoad = p.waitForEvent('framenavigated', f => !!f.parentFrame());
  await p.evaluate(() => document.querySelector('#frame').contentWindow.location.reload());
  await frameLoad;
  await frameMarks.waitFor();
  assert.equal(await frameMarks.count(), 1);
  await p.evaluate(() => {
    variant = 'dark';
    app.refresh();
  });
  assert.equal(await frameMarks.count(), 0);
  await p.keyboard.press('a');
  assert.equal(await p.evaluate(() => isHot), 1);
  await launch(p);
  await press(p, 'Notas');
  await p.getByText('Elemento · Sin localizar').waitFor();
  await p.evaluate(() => {
    variant = 'light';
    app.refresh();
  });
  await press(p, 'Volver');
  await note(p, '#one', 'Private by default');
  await p.locator('#one').evaluate(el => el.after(el.cloneNode(true)));
  await press(p, 'Notas');
  await p.getByText('Elemento · Sin localizar').waitFor();
  await p.locator('#one').first().evaluate(el => el.remove());
  await p.locator('#one').evaluate(el => { el.textContent = 'Changed'; });
  await p.getByText('Elemento · Sin localizar').waitFor();
  await p.locator('#one').evaluate(el => el.remove());
  await p.getByText('Elemento · Sin localizar').waitFor();
  await p.evaluate(() => {
    const old = document.createElement('button');
    old.textContent = 'Anonymous';
    document.body.prepend(old);
  });
  await press(p, 'Volver');
  await note(p, 'body > button:first-child', 'Anonymous target');
  await p.locator('body > button:first-child').evaluate(el => el.replaceWith(el.cloneNode(true)));
  await press(p, 'Notas');
  await p.locator('[data-ann-ui] article').first().getByText('Elemento · Sin localizar').waitFor();
  await p.evaluate(() => {
    app.destroy();
    app.destroy();
  });
  assert.equal(await p.locator('[data-ann-ui]').count(), 0);
  assert.equal(await p.frameLocator('#frame').locator('[data-ann-ui]').count(), 0);
  await p.evaluate(mount);
  assert.equal(await p.locator('#launch').count(), 1);
  assert.equal(await p.evaluate(() => app.store.list().length), 3);
  console.log('frame scroll, reload, resize, context rejection, ambiguous/changed/missing, teardown/remount');
  await c.close();
}

async function recover(browser) {
  const c = await context(browser), p = await load(c);
  const serialized = await p.evaluate(async () => {
    const base = {scope: 'document', docId: 'demo', version: 'v1', chapterId: null, kind: null, blockId: null,
      start: null, end: null, quote: '', comment: 'same', createdAt: '2026-01-01', updatedAt: '2026-01-01'};
    const notes = ['one', 'two'].map(id => ({...base, id}));
    const segment = {rootId: 'a', rootType: 'source', chapterId: null, quote: 'Hola', kind: 'original', start: 5, end: 9};
    const quote = {...base, scope: 'selection', id: 'one', quote: 'Hola',
      anchor: {type: 'segments', parts: [segment], separators: ['', '']}};
    const array = [{id: 'one', feedback: 'LEGACY_SECRET', url: location.href}];
    const groups = {'session:/here?x=1#hash': array, 'session:/there': array};
    const pins = [{id: 'one', componentId: 'comp', variantId: 'var', selector: '#target', rx: 0.3, ry: 0.7,
      textSnippet: 'not a quote', theme: 'dark', comment: 'PIN_SECRET'}];
    const sources = [['reader', {schema: 1, docId: 'demo', notes}], ['reader', {schema: 2, docId: 'demo', notes: [quote]}],
      ['lab', pins], ['vanilla', {version: 1, groups}], ['vanilla', array]];
    const originals = sources.map(([format, data], i) => ({format, key: 'key' + i, raw: JSON.stringify(data, null, 2)}));
    for (const {format, key, raw} of originals) {
      localStorage.setItem(key, raw);
      await app.store.importLegacy(format, key, raw);
      await app.store.importLegacy(format, key, raw);
    }
    const intact = originals.every(source => localStorage.getItem(source.key) === source.raw);
    return {backup: app.store.backup(), originals, intact, expected: [...notes, quote, ...pins, ...array, ...array, ...array]};
  });
  assert(serialized.intact);
  assert.deepEqual(JSON.parse(serialized.backup).originals, serialized.originals);
  await c.close();
  const fresh = await context(browser), q = await load(fresh);
  await q.evaluate(async raw => {
    await app.store.restore(raw);
    await app.store.restore(raw);
  }, serialized.backup);
  await load(fresh, q);
  const rows = await q.evaluate(() => app.store.legacy());
  assert.deepEqual(rows.map(row => row.original), serialized.expected);
  assert.deepEqual(rows.slice(-3).map(row => row.group), ['session:/here?x=1#hash', 'session:/there', 'default']);
  assert.equal(await q.evaluate(() => app.store.backup()), serialized.backup);
  assert.deepEqual(await q.evaluate(() => app.getPins()), []);
  assert.doesNotMatch(await q.evaluate(() => app.toMarkdown()), /SECRET/);
  console.log('restored unique rows:', rows.length, 'sources:', serialized.originals.length, 'identical originals, full payload, replay');
  await fresh.close();
}

async function compatibility(browser) {
  const c = await context(browser), p = await load(c);
  await p.evaluate(() => {
    app.destroy();
    const stage = document.createElement('section');
    stage.dataset.variantStage = '1';
    stage.dataset.componentId = 'header';
    stage.dataset.variantId = 'A';
    stage.innerHTML = '<button data-ann-anchor="hello">Sample</button>';
    document.body.prepend(stage);
    window.logical = 'phone';
    window.app = createLabAnnotator({...options, lab: true,
      getContext: () => ({theme: variant, viewport: logical, extensions: {sprint: 'META_SECRET'}}),
      isVariant: (component, id) => component === 'header' && id === 'A'});
    app.toggle();
  });
  assert.equal(await p.evaluate(() => app.isActive()), true);
  await note(p, '[data-ann-anchor]', 'REVIEW', true);
  const pin = await p.evaluate(() => app.getPins()[0]);
  assert.deepEqual(pin, {kind: 'element', comment: 'REVIEW', componentId: 'header', variantId: 'A', variantName: 'A', theme: 'light', viewport: 'phone'});
  assert.equal(await p.evaluate(() => app.store.list()[0].target.geometry.width), 1280);
  await p.evaluate(() => {
    logical = 'desktop';
    app.refresh();
  });
  await press(p, 'Notas');
  await p.getByText('Elemento · Sin localizar').waitFor();
  assert.deepEqual(await p.evaluate(() => app.getPins()), []);
  await p.evaluate(() => {
    logical = 'phone';
    const stage = document.querySelector('[data-variant-stage]');
    stage.dataset.variantId = 'B';
    stage.replaceChildren(stage.firstChild.cloneNode(true));
    app.refresh();
  });
  await press(p, 'Ir');
  await p.getByText(/La nota sigue disponible/).waitFor();
  assert.equal(await p.locator('[data-ann-ui] span').count(), 0);
  await p.evaluate(() => {
    document.querySelector('[data-variant-stage]').dataset.variantId = 'A';
    app.refresh();
  });
  await press(p, 'Ir');
  await p.locator('[data-ann-ui] span').waitFor();
  await p.evaluate(async () => {
    const previous = app.store.list()[0];
    await app.store.edit({...previous, comment: 'NEW_SECRET'});
    await app.store.commit();
  });
  assert.deepEqual(await p.evaluate(() => app.getPins()), []);
  assert.doesNotMatch(await p.evaluate(() => app.toMarkdown()), /SECRET/);
  console.log('lab facade (synthetic): logical and physical viewport, variant rerender, consent bound to payload');
  await c.close();
}

async function repeatedRows(browser) {
  const c = await context(browser), p = await load(c);
  await p.evaluate(() => {
    const list = document.createElement('ol');
    list.id = 'people';
    list.innerHTML = '<li>Azul<button>Editar</button></li><li>Verde<button>Editar</button></li>';
    document.body.prepend(list);
  });
  const reverse = () => p.evaluate(() => {
    const list = document.querySelector('#people');
    list.prepend(list.lastChild);
    app.refresh();
  });
  const marks = p.locator('[data-ann-ui] span');
  await launch(p);
  await press(p, 'Elemento');
  await p.locator('#people button').first().click();
  await p.locator('textarea').fill('Azul');
  assert.equal(await marks.count(), 1);
  await reverse();
  const during = await marks.count();
  await p.keyboard.press('Escape');
  await launch(p);
  await press(p, 'Continuar borrador');
  const resumed = await marks.count();
  await press(p, 'Guardar');
  await settled(p);
  await press(p, 'Notas');
  await press(p, 'Ir');
  const after = await marks.count();
  console.log('reordered identical buttons: marks during, resumed, saved', during, resumed, after);
  assert.deepEqual([during, resumed, after], [0, 0, 0]);
  await p.getByText('Elemento · Sin localizar').waitFor();
  await reverse();
  await press(p, 'Ir');
  assert.equal(await marks.count(), 1);
  await reverse();
  assert.equal(await marks.count(), 0);
  await c.close();
}

async function frameIdentity(browser) {
  const html = '<button id="save">Guardar</button>';
  files.set('/record', html);
  files.set('/different', html);
  const c = await context(browser), p = await load(c);
  const child = p.frames().find(frame => frame.parentFrame());
  const base = 'https://offline.invalid/record?id=QUERY_SECRET#FRAGMENT_SECRET';
  await child.goto(base);
  const marks = p.frameLocator('#frame').locator('[data-ann-ui] span');
  await launch(p);
  await press(p, 'Elemento');
  await child.locator('#save').click();
  await p.locator('textarea').fill('Revisar');
  await p.getByRole('checkbox').check();
  await press(p, 'Guardar');
  await settled(p);
  await press(p, 'Notas');
  const pin = p.frameLocator('#frame').getByRole('button', {name: 'Editar nota 1'});
  await press(p, 'Volver');
  await pin.click();
  assert.equal(await p.locator('textarea').inputValue(), 'Revisar');
  await press(p, 'Descartar');
  await press(p, 'Notas');
  await press(p, 'Ir');
  await marks.waitFor();
  const reload = p.waitForEvent('framenavigated', frame => frame === child);
  await child.evaluate(() => location.reload());
  await reload;
  await marks.waitFor();
  assert.equal(await p.evaluate(() => app.getPins().length), 1);
  const exports = await p.evaluate(() => [app.report(), app.toMarkdown(), app.store.backup(), events]);
  assert.doesNotMatch(JSON.stringify(exports), /QUERY_SECRET|FRAGMENT_SECRET/);
  const relocated = [];
  for (const address of [base.replace('QUERY_SECRET', 'other'), base.replace('record', 'different'),
    base.replace('FRAGMENT_SECRET', 'other')]) {
    await child.goto(address);
    await child.locator('#save').waitFor();
    await p.evaluate(() => app.refresh());
    await launch(p);
    assert.equal(await pin.count(), 0);
    await press(p, 'Notas');
    await press(p, 'Ir');
    relocated.push([await marks.count(), await p.evaluate(() => app.getPins().length)]);
    await p.keyboard.press('Escape');
    await child.goto(base);
    await p.evaluate(() => app.refresh());
    await p.waitForFunction(() => app.getPins().length === 1);
  }
  console.log('same iframe src, new document/query/hash: marks and public rows', relocated);
  assert.deepEqual(relocated, [[0, 0], [0, 0], [0, 0]]);
  await p.evaluate(() => {
    const raw = JSON.parse(app.store.backup());
    delete raw.notes[0].target.frameDocument;
    app.destroy();
    localStorage.setItem(app.store.key, JSON.stringify(raw));
    window.app = Annotator.mount(options);
  });
  await launch(p);
  await press(p, 'Notas');
  await p.getByText('Elemento · Sin localizar').waitFor();
  assert.equal(await p.evaluate(() => app.store.list()[0].comment), 'Revisar');
  await c.close();
}

async function damagedDraft(browser) {
  const c = await context(browser), p = await load(c);
  await launch(p);
  await note(p, '#one', 'Original');
  await note(p, '#two', 'Other');
  const result = await p.evaluate(() => {
    const original = app.store.backup();
    const state = JSON.parse(original);
    state.draft = {...state.notes[1], id: state.notes[0].id};
    const broken = JSON.stringify(state);
    let rejected = false;
    try { app.store.restore(broken); }
    catch { rejected = true; }
    const intact = app.store.backup() === original;
    const key = app.store.key;
    app.destroy();
    localStorage.setItem(key, broken);
    const store = Annotator.openStore(options);
    return {rejected, intact, status: store.status, recovered: store.recovery() === broken, untouched: localStorage.getItem(key) === broken};
  });
  console.log('same-ID draft on different target: restore / localStorage', result);
  assert.deepEqual(result, {rejected: true, intact: true, status: 'corrupt', recovered: true, untouched: true});
  await c.close();
}

async function run() {
  const browser = await chromium.launch({executablePath: CHROME});
  try {
    console.log(browser.version());
    await wrappedLink(browser);
    await scrolling(browser);
    await markers(browser);
    for (const touch of [false, true]) {
      await gesture(browser, touch);
      await quote(browser, touch);
    }
    await privacy(browser);
    await failures(browser);
    await lifecycle(browser);
    await recover(browser);
    await compatibility(browser);
    await repeatedRows(browser);
    await frameIdentity(browser);
    await damagedDraft(browser);
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log('network beyond explicit navigation:', requests, 'page errors:', errors);
  } finally { await browser.close(); }
}

run().catch(error => {
  console.error(error, errors, requests);
  process.exitCode = 1;
});
