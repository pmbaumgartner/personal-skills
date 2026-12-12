# Sources and version checks

Checked 2026-12-11 against installed Pi 1.9.1 and published Pi 1.10.0. Use the target project’s dependencies and host version when they differ from the latest release.

## Verify a Pi contract

- Check `pi --version` and the project manifest or lockfile. In `@earendil-works/pi-coding-agent`, start with `dist/index.d.ts` for public exports and `dist/core/extensions/types.d.ts` for callback signatures. In `@earendil-works/pi-tui`, check `dist/index.d.ts` and the relevant component declaration.
- Use the matching package’s `docs/` and `examples/extensions/`. Useful examples include `preset.ts` for selection, `tools.ts` for settings, `overlay-qa-tests.ts` for focus, and `modal-editor.ts` for editor input.
- For behavior the types omit, inspect `dist/modes/interactive/interactive-mode.js`, `dist/modes/interactive/components/`, `dist/core/tools/renderers/`, or `pi-tui/dist/components/`.

[Terminal UI](https://docs.pi.dev/latest/tui) covers rendering and input. [Extensions](https://docs.pi.dev/latest/extensions) covers lifecycle and renderers. [RPC Extension UI](https://docs.pi.dev/latest/rpc-extension-ui) describes client behavior. Check the [changelog](https://pi.dev/changelog) for release differences and [Skills](https://docs.pi.dev/latest/skills) for discovery.

## Design influences

The design guidance adapts hierarchy and density ideas from [gfargo/tui-design-skill](https://github.com/gfargo/tui-design-skill), focus and interaction patterns from [hyperskills](https://github.com/hyperb1iss/hyperskills/tree/main/skills/tui-design), and screenshot comparison from [designing-tuis](https://github.com/albert-lv/designing-tuis/blob/main/SKILL.md).
