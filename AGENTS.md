# Contributing to Annotator

For **using** the tool on a page, follow [SKILL.md](SKILL.md). For changes to Annotator itself, start with [README.md](README.md) and the [checks](.agents/validation.md).

## Memory

The README owns behavior, interaction examples and integration. [STATE.md](STATE.md) records current scope and limits. Git history records changes. Keep local work notes in ignored tasks/; no external checkout or credentials are needed to build.

## Invariants

- Keep the skill self-contained. Resolve resources relative to the skill, not the user's project. The Python entrypoint defines assembly order; never hand-edit generated files.
- Keep the classic script offline and dependency-free. Preserve the MIT notice and GPL license in redistributions.
- A review copy must never replace its input. Keep the toolbar compact, preserve vertical swipes, avoid autofocus, and hide annotation UI on print.
- Never infer consent from existing notes. Keep backups, raw targets, drafts and local state out of shared reports. Reject invalid imports without partial application.
- Test on synthetic pages and keep evidence local. Do not commit browser profiles, review outputs, user notes or private paths.
