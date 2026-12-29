# Annotator

**Turn an HTML file into a page people can comment on.** Pin a note to a button, select several elements, quote a passage or draw a rectangle. Send selected feedback back to a coding agent as Markdown or JSON.

No account, backend, browser extension or React. Python builds the review copy; the toolbar runs entirely in the browser. The interface is currently in Spanish.

<p align="center">
  <img src="docs/pins.png" width="30%" alt="Three numbered pins and the mobile toolbar">
  <img src="docs/area.png" width="30%" alt="A selected area and its comment editor">
  <img src="docs/notes.png" width="30%" alt="The private list of saved notes">
</p>

## Use it with an agent

This repository is an [Agent Skill](SKILL.md). For clients that discover skills in `.agents/skills`, run this from your project root:

```sh
git clone --depth 1 https://github.com/Heeervas/annotator.git .agents/skills/annotator
```

For other clients, place the whole `annotator` folder in their skills directory, or point the agent directly at `SKILL.md`. Keep `scripts/` and `runtime/` together. Reload skills if required by your client.

> Add Annotator to `index.html`. Make a review copy next to the original and leave the original untouched.

> Ponle Annotator a `prototipo.html` para que pueda revisarlo en el móvil.

## Try it without an agent

From the repository root, with Python 3.9+ and no extra packages:

```sh
python3 scripts/build_annotator.py review.html \
  --html runtime/annotator/example.html --document marisma
```

Open `review.html` in a modern browser. Click **Anotar**, then **Ver mareas**. Instead of opening the tide table, the button now takes a comment. Press **Guardar**, then tap the numbered pin to edit it. Close the toolbar to use the page normally.

| Tool | Gesture |
| --- | --- |
| **Elemento** | Tap one target. |
| **Varios** | Toggle multiple targets, scroll between them and confirm with ✓. |
| **Área** | Drag diagonally, or hold for 300 ms on touch before drawing. Vertical swipes scroll. |
| **Texto** | Select text normally or choose **Dos toques** and tap the two endpoints. Confirm with ✓. |

For your own file, change the input, choose a **new output next to it** and set a stable `--document` ID. The builder refuses to overwrite files. It inserts the script into UTF-8 HTML (up to 32 MiB) without bundling the page's assets. A page that already needs the network still needs it.

## Share a report, keep a backup

1. When saving a comment, tick **Compartir en el informe de esta sesión** if you want to share it. Describe the target in your comment, e.g. “Make the Save button easier to find on mobile.”
2. Before reloading, open **Notas → Copias privadas e informe → Informe MD** or **Informe JSON**. Check the report before sending it. The standalone report includes approved comments and their selection type, not raw selectors, quoted passages or screenshots. Reloading clears sharing consent, not persisted notes.
3. For recovery choose **Copia JSON** instead. This archive is private: it can include drafts, page text and imported originals. Restore with **Restaurar o importar** using the same document ID and storage scope. Markdown is not a backup format.

Notes stay in the current browser and origin when storage is available. `file:` storage varies by browser. Check the save status and export a private backup before changing origin or closing an unsaved review. Archives are limited to 5 MiB. Only use trusted pages: other scripts on the same origin can read local data. Annotator does not sandbox the host page.

## Mount in an app

Generate a classic script with `python3 scripts/build_annotator.py annotator.js`. Load it once in the development or review build, just before `</body>`:

```html
<script src="./annotator.js"></script>
<script>
  const review = window.Annotator.mount({ documentId: 'checkout-v1' });
</script>
```

Use stable `id` or `data-ann-anchor` values. If an anchor cannot be verified, the note remains in the list instead of jumping to a guessed location. Call `review.refresh()` after a view change and `review.destroy()` before replacing the document. `review.report()` and `review.toMarkdown()` return the shareable projection. The `review.store` API is private.

For a strict content security policy, put the mount call in an approved external script and check that the policy permits the component's styles. Do not relax the site's policy just for a review.

## Development and license

See [validation](.agents/validation.md) for the Node and browser tests. Edit the sources, not generated review files.

Copyright © 2026 Heeervas and contributors. Annotator and its agent skill are licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). Distributed without warranty. Generated review copies include the Annotator runtime; preserve its license notices when redistributing it.

The toolbar, editor, markers and some SVG paths adapt [Agentation Vanilla](https://github.com/fitzzz/agentation-vanilla/tree/855c3df) under MIT. Its [copyright and permission notice](runtime/annotator/marks.js) is included in every build.
