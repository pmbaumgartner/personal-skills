# Pi integration

Use the project’s target version of `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui`. Check the relevant public declarations and bundled examples listed in [sources](sources.md). Let Pi own the terminal, render loop, and input protocols.

## Modes and dialogs

`ctx.hasUI` covers both TUI and RPC. Use `ctx.mode === "tui"` for custom components, overlays, terminal input, and editor or footer factories. In RPC, `custom()` resolves to `undefined`. Clients receive dialogs, notifications, status, string-array widgets, titles, and editor text updates. Print and JSON modes cannot prompt. Keep tool results useful without UI. If an action requires confirmation, proceed only on explicit approval.

- `ctx.ui.select` takes strings. It scrolls long lists. Use `confirm` for yes/no and `input` for one line. These three accept `{ timeout, signal, blockedKind }` as optional dialog settings. Timeout is in milliseconds. Cancellation returns `false` for confirmation and `undefined` for selection or input.
- `ctx.ui.editor(title, prefill?)` edits multiline text and returns `undefined` on cancellation. It takes no dialog options.
- `blockedKind` describes the request to supporting terminals. Defaults are `"permission"` for confirmation and `"question"` for selection and input. For a destructive choice where Enter should be safe, use a selector with Cancel first and `blockedKind: "permission"`. Pi’s TUI confirmation starts on Yes.

## Shared surfaces

Namespace `ctx.ui.setStatus(key, text)` and `setWidget(key, content)` keys by extension. Pass `undefined` as the value to clear either. Widgets take lines or a component factory with optional placement `"aboveEditor"` or `"belowEditor"`. Use `setWorkingMessage`, `setWorkingIndicator`, or `setWorkingVisible` for streaming progress.

Header and footer replacements overwrite other factories. Clearing restores Pi’s built-in component. A replacement footer should render `footerData.getExtensionStatuses()` so other extensions remain visible. The bundled `custom-footer.ts` example omits them.

For prompt completions, wrap the current provider with `ctx.ui.addAutocompleteProvider`. Before calling `ctx.ui.setEditorComponent`, check `ctx.ui.getEditorComponent()` and compose with the existing factory where possible. The factory receives an `EditorTheme`. When extending `CustomEditor`, forward unhandled keys to `super.handleInput(data)` to preserve agent controls.

## Rendering and themes

- Fit every line within `render(width)`, including padding. Use `visibleWidth`, `truncateToWidth`, `sliceByColumn`, and `wrapTextWithAnsi` for terminal cells. Pi resets styling and hyperlinks at each line break.
- Treat returned arrays as read-only, including `super.render(width)`. Copy before editing. Return a new array when output changes because parents reuse unchanged arrays by identity.
- Keep I/O and domain state changes out of rendering. After a state change, invalidate affected caches and call `tui.requestRender()`. Cache expensive layouts by width and content. Clear cached styles in `invalidate()` on theme changes.
- Use the injected `theme.fg`, `theme.bg`, or `theme.style` and semantic tokens. Pi exports `getSelectListTheme()`, `getSettingsListTheme()`, and `getMarkdownTheme()`. For an embedded `Editor`, supply `{ borderColor: text => theme.fg("accent", text), selectList: getSelectListTheme() }`. See `question.ts` for the shape.

## Input and focus

Use the injected `keybindings.matches(data, id)` for configured actions and `matchesKey` for local keys. Build hints from `keybindings.getKeys(id)` and `rawKeyHint`. Omit unbound actions. Prefer `pi.registerCommand` or `pi.registerShortcut` over intercepting raw terminal input.

- `SelectList` handles navigation and choice. For typed filtering, route editing keys to an `Input` and call `list.setFilter(input.getValue())` when the query changes. This matches prefixes of `item.value` and resets selection. Filter the source items yourself for label or fuzzy matching. Route `tui.select.*` navigation and confirmation to the list.
- Forward the active child’s `capturesViewportInput` so fullscreen paging reaches the list. For a custom paged list, set it to `true` and use `getSelectPageIndex`. Mouse events reach components only in fullscreen. Keep a keyboard path.
- Propagate `focused` to a wrapped `Input` or `Editor`. A component drawing its own cursor implements `Focusable`, emits `CURSOR_MARKER` immediately before the cursor when focused, and wraps the cursor cell with `renderFakeCursor()` for hardware cursor and IME support.

## Custom views and lifecycle

Create a fresh component per `ctx.ui.custom((tui, theme, keybindings, done) => …)`. Inline views share the editor slot and stack with dialogs. Finish with `done(result)` on selection or cancellation. Pi resolves the promise and disposes the component. Release timers and subscriptions in `dispose()` and ignore stale completions. For cancellable work, see `BorderedLoader` in `qna.ts`.

For a view waiting on the user, pass `blocked` in the second argument, for example `{ blocked: { kind: "question", message: "Choose a preset" } }`. Other kinds are `"permission"` and `"auth"`. Omit this for loaders. Inline views report blocked while visible. Overlays stay blocked until completion, even when hidden or covered.

With `overlay: true`, size `overlayOptions.width` and `maxHeight` in cells or percentages. Use `visible(width, height)` for responsive visibility. Keep a blocking prompt reachable at small sizes. For passive overlays use `nonCapturing: true`. Use `onHandle` for `focus()`, `unfocus()` or temporary `setHidden()`. Calling `handle.hide()` bypasses `done` and can leave the caller waiting.

Start session resources in `session_start` and release them idempotently in `session_shutdown`. Return after `await ctx.reload()` because the runtime has been replaced.

## Transcript renderers

Use `renderCall` and `renderResult` on your own tool. For other tools, `pi.registerToolRenderer((name, next) => …)` should delegate unrelated names to `next()`. For the target, `next() ?? mine` supplies a fallback. To override just the result while retaining the call renderer, return `{ ...next(), renderResult }`.

Expect missing arguments until `context.argsComplete` is true. Check `context.isPartial` and `context.isError` before showing a final outcome. Use `context.state` across call and result, `context.lastComponent` for safe reuse within a slot, and `context.invalidate()` for row updates. Only final results can supply `context.durationMs`. Use Pi’s default frame unless providing your own, in which case set `renderShell: "self"` and apply `context.outputPad`.

Pair `pi.registerEntryRenderer` with `pi.appendEntry` for UI-only session data, or `pi.registerMessageRenderer` with `pi.sendMessage` for model-visible content. Show detail when `options.expanded`. For expansion hints use `context.keyHint("app.tools.expand", "to expand")` on tools and `options.keyHint` on entries or messages. Check the corresponding `keyText` before showing the hint. Imported binding helpers can resolve a separate Pi instance.
