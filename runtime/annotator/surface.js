// Visual vocabulary and cursor/trash paths adapted from Vanilla (MIT notice in marks.js).
const css = `
*{box-sizing:border-box}
[hidden],output:empty{display:none!important}
section{--gap:12px;--top:calc(var(--visual-top,0px) + max(var(--gap),env(safe-area-inset-top)));
  --end:calc(var(--visual-top,0px) + var(--visual-height,100dvh) - max(20px,env(safe-area-inset-bottom)));
  --right:max(12px,env(safe-area-inset-right));--left:max(12px,env(safe-area-inset-left));--blue:#006eac;
  --shadow:0 12px 40px #0f172a24,0 3px 12px #0f172a1c;--line:#e4e4e7;
  font:14px/1.4 ui-sans-serif,system-ui,sans-serif;letter-spacing:normal;color:#18181b;color-scheme:light;
  position:fixed;top:var(--end);right:max(20px,var(--right));transform:translateY(-100%);
  max-width:calc(100vw - var(--left) - var(--right));overflow-wrap:anywhere;pointer-events:none}
section.closed[data-lab]{top:var(--top);right:var(--right);transform:none}
section:not(.closed){right:auto;left:50%;transform:translate(-50%,-100%)}
section.top{top:var(--top);transform:translateX(-50%)}
section.editor,section.list{width:346px;background:white;border-radius:14px;box-shadow:var(--shadow);
  max-height:calc(var(--end) - var(--top));overflow:auto;overscroll-behavior:contain;pointer-events:auto}
section.editor.near{top:clamp(var(--top),var(--y),calc(var(--end) - var(--height)));
  left:clamp(var(--left),var(--x),calc(100vw - var(--right) - var(--width)));transform:none}
.list header{position:sticky;top:0;background:white;z-index:1}
section.list{max-height:min(65dvh,calc(var(--end) - var(--top)))}
button,textarea,select,input{font:inherit;color:inherit}
button,select{min-height:36px;border:0;border-radius:9px;padding:0 11px;background:transparent;
  color:#51515b;cursor:pointer;font-size:13px;font-weight:600;touch-action:manipulation}
button:focus-visible,textarea:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{
  outline:2px solid #0073b5;outline-offset:-2px}
button.main{background:var(--blue);color:white;padding-inline:16px}
button.warn{color:#ae261a}
button:active{transform:scale(.94)}
button{-webkit-tap-highlight-color:transparent}
.tool:active{background:#0002}
.bar .tool:active{background:#45454a}
svg{display:block;width:20px;height:20px;flex-shrink:0;pointer-events:none}
.bar,#launch{background:#171717;color:#fafafa;box-shadow:var(--shadow),inset 0 0 0 1px #ffffff20;
  display:flex;align-items:center;border-radius:30px;pointer-events:auto;user-select:none}
.bar{padding:5px 7px;gap:3px;white-space:nowrap;justify-content:center}
#launch,.tool{display:grid;place-items:center;position:relative;padding:0;min-width:0;width:36px;height:36px;border-radius:50%}
#launch{width:44px;height:44px}
#launch svg{width:23px;height:23px}
.bar .tool{color:#c4c4ca;flex-shrink:1}
.bar .tool[aria-pressed=true]{background:#0284c7;color:white}
.bar .tool.done{color:#171717;background:#fafafa}
.bar .tool.done::after{background:#171717;color:white;box-shadow:0 0 0 1px white}
.bar .main{border-radius:24px}
.bar .tool:focus-visible,#launch:focus-visible{outline:2px solid white;outline-offset:-2px}
.bar hr{border:0;border-left:1px solid #ffffff36;height:20px;margin:0 3px}
[data-count]::after{content:attr(data-count);background:#ffffff;color:#171717;
  position:absolute;right:-2px;top:-2px;font:700 11px/16px system-ui;min-width:16px;border-radius:14px;
  padding-inline:3px;box-shadow:0 0 0 2px #171717}
section.top .bar .tool:nth-last-child(2) svg{transform:rotate(180deg)}
.bar button[data-count]::after{box-sizing:border-box;top:-5px;right:-5px;min-width:16px;box-shadow:0 0 0 1.5px #171717}
#launch[data-count]::after{background:var(--blue);color:white;box-shadow:0 0 0 2px #fff}
#launch.warn::after{background:#ffcb6b;color:#171717}
#launch::before,.bar .tool::before{content:attr(aria-label);display:none;position:absolute;padding:5px 8px;
  background:#171717;color:white;border-radius:7px;bottom:calc(100% + 13px);white-space:nowrap;font:500 13px/1.35 system-ui}
.top .bar .tool::before{bottom:auto;top:calc(100% + 13px)}
.bar .tool:first-child::before{left:0}
#launch::before,.bar .tool:last-child::before,.bar .tool:nth-last-child(2)::before{right:0}
#launch:focus-visible::before,.bar .tool:focus-visible::before{display:block}
.hint,output{display:block;font-size:13px;line-height:1.4;padding:9px 14px}
.capture output,.hint{width:fit-content;max-width:100%;margin:0 auto 8px;border-radius:12px;background:white;box-shadow:var(--shadow)}
.hint{padding:6px 12px;display:none;text-align:center}
.hint button{padding-inline:6px;color:var(--blue);pointer-events:auto}
.hint:has(button),.hint.always{display:block}
.hint.quiet{position:absolute;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip-path:inset(50%)}
.capture:has(.hint button,.hint.always) .bar .tool::before{bottom:calc(100% + 74px)}
.capture.top:has(.hint button,.hint.always) .bar .tool::before{bottom:auto;top:calc(100% + 74px)}
@media (hover:hover) and (pointer:fine){
  :is(article,header,.row) .tool:is(:focus-visible,:hover)::after{
    content:attr(aria-label);position:absolute;right:80%;background:#171717;color:white;white-space:nowrap;
    padding:4px 8px;border-radius:6px;pointer-events:none;z-index:2}
  header .tool:first-child:is(:focus-visible,:hover)::after{left:80%;right:auto}
  .row .tool:is(:focus-visible,:hover)::after{left:90%;right:auto}
}
.capture.top>div{display:flex;flex-direction:column-reverse}
.top .hint{margin:8px auto 0}
output.warning,#message{color:#8e350b;background:#fff2dc}
.capture:has(output:not(:empty)) .hint:not(:has(button)){display:none}
.capture:has(output:not(:empty)) .tool::before{display:none}
.retry{background:white;pointer-events:auto;display:block;margin:0 auto 6px;color:var(--blue)}
header,.row{display:flex;align-items:center;gap:6px}
header{min-height:44px;padding:4px 8px 4px 14px;border-bottom:1px solid var(--line);justify-content:space-between}
header strong{font-weight:650;letter-spacing:-.25px;flex:1;min-width:0}
header svg{color:#676772;width:18px;height:18px}
header .tool{flex:none}
textarea{width:100%;display:block;resize:vertical;min-height:68px;padding:12px 14px;
  border:0;background:transparent;color:inherit;font:15px/1.45 system-ui}
textarea::placeholder{color:#686872}
label{display:flex;align-items:center;gap:8px;cursor:pointer;color:#51515b;padding:6px 14px;min-height:36px;font-size:13px}
input{max-width:100%}input[type=checkbox]{margin:0;width:17px;height:17px;accent-color:var(--blue);flex:none}
.row{flex-wrap:wrap;justify-content:flex-end;padding:7px 8px;border-top:1px solid var(--line)}
.row .warn{margin-right:auto}
small,.list output:not(.warning):not(#message){display:block;font:13px/1.4 system-ui;color:#5a5a66}
small{margin:8px 14px}
article,details{border-bottom:1px solid var(--line);padding:7px 14px}
details{padding-block:3px}
article:has(>small){display:block}
article{display:flex;align-items:center;gap:6px}
article>div{flex:1;min-width:0}
article small,details small{margin:3px 0}
article p,blockquote{white-space:pre-wrap;margin:4px 0;max-height:7em;overflow:auto}
blockquote{font-size:13px;color:#44444c;background:#f4f4f5;border-left:3px solid var(--blue);padding:5px 9px}
.editor blockquote{margin:6px 14px;max-height:4em}
article b{background:#ededf0;font:650 12px/24px system-ui;text-align:center;min-width:24px;border-radius:14px}
article button{flex:none}
summary{padding:6px 0;cursor:pointer;font-weight:550;font-size:13px}
details .row{padding-inline:0;border:0;justify-content:flex-start}
details button,select{background:#f4f4f5}
@media (hover:hover) and (pointer:fine){
  button:hover{background:#ededf0;color:#18181b}button.main:hover{background:#025f96;color:white}
  #launch:hover::before,.bar .tool:hover::before{display:block}
  .bar .tool:hover:not([aria-pressed=true]):not(.done){background:#343437;color:white}
}
@media (pointer:coarse),(max-width:600px){
  .bar{padding:3px 5px;gap:0}.tool,button,select,label,summary{min-height:44px}.tool{width:44px}
  .hint{display:block}.bar .tool:focus-visible::before{display:none}textarea,select,input{font-size:16px}
  .bar .tool[aria-pressed=true],.bar .tool.done{background-clip:content-box;padding:3px}
  .bar button[data-count]::after{right:0;top:0}
}
@media (prefers-reduced-motion:no-preference){button{transition:background 120ms,color 120ms,transform 120ms}}
@media (prefers-reduced-motion:reduce){button:active{transform:none}}
@media print{section{display:none!important}}
`;

const shapes = {
  launch: 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-5 3v-3a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM8 9h8M8 13h5',
  element: 'M5 3l12 8-5 2 3 6-2.5 1.2-3-6-4 4V3z',
  area: 'M8 4H5a1 1 0 0 0-1 1v3m0 3v2m0 3v3a1 1 0 0 0 1 1h3m3 0h2m3 0h3a1 1 0 0 0 1-1v-3m0-3v-2m0-3V5a1 1 0 0 0-1-1h-3m-3 0h-2',
  multiple: 'M13 13H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1zm-2 4v2a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1h-2',
  text: 'M5 7V4h14v3M12 4v16m-4 0h8', notes: 'M8 6h12M8 12h12M8 18h8M4 6h.1M4 12h.1M4 18h.1',
  move: 'M5 11l7-7 7 7M12 4v12M5 20h14', close: 'M6 6l12 12M6 18 18 6',
  done: 'M5 12l5 5L20 7', back: 'M10 5l-7 7 7 7M3 12h17',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3',
  locate: 'M3 12h4m10 0h4M12 3v4m0 10v4M5 12a7 7 0 1 1 14 0 7 7 0 1 1-14 0',
  edit: 'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3', draft: 'M5 9l7 7 7-7'
};

function element(tag, value = '') {
  const node = host.document.createElement(tag);
  node.textContent = value;
  return node;
}

const modes = {element: 'Elemento', multiple: 'Varios', area: 'Área', text: 'Texto', document: 'Documento', chapter: 'Capítulo'};
const tips = {element: 'Elemento · Toca lo que quieras comentar', multiple: 'Varios · Toca para añadir o quitar',
  area: 'Área · Arrastra en diagonal o mantén y traza', text: 'Texto · Selecciona o usa'};

// Stop delegated observers at both editor boundaries without cancelling native
// editing, IME or clipboard defaults. This cannot isolate capture listeners.
function protectInput(root, active = () => true) {
  const events = ['keydown', 'keypress', 'keyup', 'beforeinput', 'textInput', 'input', 'change',
    'compositionstart', 'compositionupdate', 'compositionend', 'beforecopy', 'beforecut', 'beforepaste',
    'copy', 'cut', 'paste', 'select', 'selectionchange', 'click', 'dblclick', 'contextmenu',
    'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend',
    'dragstart', 'drag', 'dragenter', 'dragleave', 'dragover', 'drop', 'dragend', 'focusin', 'focusout'];
  const contain = e => {
    if (active() || !e.type.startsWith('key')) { e.stopPropagation(); }
  };
  for (const event of events) { root.addEventListener(event, contain); }
  return () => {
    for (const event of events) { root.removeEventListener(event, contain); }
  };
}

class Surface {
  constructor(life, lab) {
    this.life = life;
    const shadow = overlay(host.document);
    this.host = shadow.host;
    this.panel = element('section');
    this.panel.setAttribute('aria-label', 'Annotator');
    this.panel.lang = 'es';
    if (lab) { this.panel.setAttribute('data-lab', ''); }
    const style = element('style', css);
    shadow.append(style, this.panel);
    this.status = element('output');
    this.message = element('output');
    this.message.id = 'message';
    this.message.setAttribute('role', 'alert');
    this.body = element('div');
    this.launch = this.tool('launch', 'Anotar', () => this.menu());
    this.launch.id = 'launch';
    this.panel.append(this.launch, this.message, this.status, this.body);
    const viewport = S.viewport(this.panel);
    life.own(viewport.destroy);
    life.own(() => this.host.remove());
    life.own(protectInput(shadow, () => this.opened()));
    if (host.visualViewport) {
      for (const event of ['scroll', 'resize']) { life.listen(host.visualViewport, event, () => this.refresh()); }
    }
  }

  guard(fn) {
    try { return fn(); }
    catch (error) { this.error(error); }
  }

  error(error) {
    this.message.textContent = error?.name === 'Error' ? error.message : 'Operación no disponible. Conserva el original.';
    this.panel.scrollTop = 0;
    this.refresh();
  }

  button(label, fn, kind = '') {
    const button = element('button', label);
    button.type = 'button';
    button.className = kind;
    button.onclick = () => this.guard(fn);
    return button;
  }

  row(...items) {
    const row = element('div');
    row.className = 'row';
    row.append(...items);
    return row;
  }

  tool(shape, label, fn) {
    const button = this.button('', fn, 'tool');
    button.setAttribute('aria-label', label);
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="' + shapes[shape] + '"/></svg>';
    return button;
  }

  opened() { return this.view !== 'closed'; }

  screen(view, ...children) {
    const open = view !== 'closed';
    this.view = view;
    this.panel.className = view + (view === 'capture' && this.top ? ' top' : '');
    this.launch.hidden = open || !!this.navigation;
    this.panel.hidden = !open && !!this.navigation;
    this.message.textContent = '';
    this.body.replaceChildren(...children);
    this.panel.scrollTop = 0;
    this.onPanel?.(open);
    const focus = open ? this.activeTool || this.body.querySelector('button') : this.navigation?.returnFocus?.() || this.launch;
    this.activeTool = null;
    if (open || this.focused) { focus.focus({preventScroll: true}); }
    this.focused = open;
  }

  badge(button, value) {
    if (value) { button.setAttribute('data-count', value); }
    else { button.removeAttribute('data-count'); }
  }

  indicate(number, alert, draft) {
    const count = number ? ' · ' + number : '';
    const pending = draft ? ' · Borrador' : '';
    this.launch.setAttribute('aria-label', 'Anotar' + count + pending + (alert ? ' · Atención' : ''));
    this.launch.className = alert ? 'warn' : '';
    this.badge(this.launch, alert ? '!' : number || (draft && '•'));
  }

  move() {
    const label = () => this.top ? 'Mover abajo' : 'Mover arriba';
    const button = this.tool('move', label(), () => {
      this.top = !this.top;
      this.panel.classList.toggle('top', this.top);
      button.setAttribute('aria-label', label());
    });
    button.onpointerdown = e => e.preventDefault();
    return button;
  }

  guide(message, always = true) {
    const hint = this.hint;
    hint.textContent = message;
    hint.className = always ? 'hint always' : 'hint';
    const revision = this.guidance = {};
    this.life.delay(() => {
      if (this.guidance === revision) { hint.className = 'hint quiet'; }
    }, 3500);
  }

  capture(mode, draft, number, done, twoTaps) {
    const bar = element('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Anotar');
    this.hint = element('div', tips[mode] || '');
    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    if (draft) {
      bar.append(this.button('Continuar borrador', draft, 'main'));
      this.hint.hidden = true;
    } else {
      for (const key of Object.keys(tips)) {
        const tool = this.tool(key, modes[key], () => this.begin(key));
        tool.setAttribute('aria-pressed', key === mode);
        tool.setAttribute('aria-description', tips[key]);
        if (key === mode) { this.activeTool = tool; }
        bar.append(tool);
      }
      bar.append(element('hr'));
    }
    if (mode === 'text') {
      this.hint.append(this.button('Dos toques', () => {
        twoTaps();
        this.message.textContent = '';
        this.guide('Texto · Toca el inicio y después el final');
      }));
    } else if (mode) {
      this.guide(tips[mode], false);
    }
    if (mode === 'multiple' || mode === 'text') {
      this.done = this.tool('done', 'Anotar', done);
      this.done.className = 'tool done';
      this.done.onpointerdown = e => e.preventDefault();
      bar.append(this.done);
    } else {
      const notes = this.tool('notes', 'Notas', () => this.list());
      this.badge(notes, number);
      bar.append(notes);
    }
    bar.append(this.move(), this.tool('close', 'Cerrar', () => this.close()));
    this.screen('capture', this.hint, bar);
  }

  count(n) {
    this.done.setAttribute('aria-label', 'Anotar (' + n + ')');
    this.badge(this.done, n);
    this.message.textContent = '';
    this.guide(n ? 'Varios · Selección: ' + n + ' · Confirma con ✓' : tips.multiple, false);
  }

  position(box) {
    if (this.view !== 'editor') { return; }
    const panel = this.panel;
    const {offsetWidth: width, offsetHeight: height} = panel;
    const view = host.visualViewport || {offsetTop: 0, height: host.innerHeight};
    const bottom = view.offsetTop + view.height - 20;
    const desktop = host.innerWidth > 640;
    const above = box && box.y + box.height + height + 12 > bottom && box.y > height + 24;
    panel.classList.toggle('near', !!box && (desktop || above));
    if (!box) { return; }
    let x = box.x, y = box.y + box.height + 12;
    if (above) { y = box.y - height - 12; }
    if (!desktop) {
      x = (host.innerWidth - width) / 2;
    } else if (y + height > bottom) {
      x = box.x > width + 24 ? box.x - width - 12 : box.x + box.width + 12;
      y = box.y;
    }
    for (const [key, value] of Object.entries({x, y, width, height})) {
      panel.style.setProperty('--' + key, value + 'px');
    }
  }

  editor(note, save, discard, change, remove) {
    const field = element('textarea');
    field.rows = 3;
    // Native maxlength silently truncates pasted notes before validation.
    field.value = note.comment;
    field.spellcheck = false;
    field.autocomplete = 'off';
    field.setAttribute('aria-label', 'Comentario');
    field.placeholder = 'Escribe un comentario…';
    const consent = element('input');
    consent.type = 'checkbox';
    const label = element('label');
    label.append(consent, ' Compartir en el informe de esta sesión');
    const header = element('header');
    const title = element('strong', this.caption(note.target));
    header.append(title, this.tool('draft', 'Cerrar y conservar borrador', () => this.close()));
    const contents = [header];
    const description = this.describe(note.target);
    if (description) { contents.push(element('small', description)); }
    if (note.target.selection) { contents.push(element('blockquote', note.target.selection.quote)); }
    const actions = [];
    if (remove) {
      const trash = this.tool('trash', 'Borrar', remove);
      trash.className = 'tool warn';
      actions.push(trash);
    }
    actions.push(this.button('Descartar', discard), this.button('Guardar', () => save(field.value, consent.checked), 'main'));
    field.oninput = () => this.guard(() => {
      change(field.value);
      this.message.textContent = '';
    });
    this.screen('editor', ...contents, field, label, this.row(...actions));
  }
}
