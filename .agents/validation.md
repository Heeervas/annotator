# Checking the package

Start in a clean checkout. Use Python 3.9+ and a recent Node.js with the built-in test runner (Node 22+ recommended). No npm packages are needed for the build or unit tests.

~~~sh
python3 -B scripts/build_annotator.py - | node --check
node --test tests/annotator.test.js
git diff --check
~~~

Run the README example with a fresh output filename. Check that the source is unchanged and that a second build to the same file is rejected. For the skill, also invoke the builder by absolute path from a different working directory. Check SKILL.md frontmatter, all local links, and that no personal information or generated notes have entered the staged files.

## Browser integration

The standalone browser suite uses an installed Chrome or Chromium, Playwright Core (tested with 1.63.0), and Poppler's pdftotext. Set CHROME to the executable path and make playwright-core resolvable by Node. Use a fresh directory, not a real user profile.

~~~sh
export EVIDENCE_DIR="$(mktemp -d)"
node tests/annotator.browser.cjs
~~~

Expect exit 0, no page errors, and no requests beyond the synthetic navigation. Inspect phone and desktop screenshots in the evidence directory. Check that scrolling does not select a region, that links are accessible after closing the toolbar, and that unshared notes stay out of public reports and print. Touch emulation does not validate physical devices.
