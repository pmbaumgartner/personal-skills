# Pi conventions

These are defaults for matching Pi’s built-in components. Follow the user’s choices and the extension’s established patterns where they differ. The sample keys below assume Pi’s default bindings.

## Selectors and commands

A typical temporary selector uses `DynamicBorder` above and below, one column of indentation, and blank lines between groups. On a short screen, reclaim padding before hiding choices or controls.

```text
────────────────────────────────────────────────

 Switch preset

 → review     Read-only tools, high thinking
   implement  All tools, medium thinking
   explore    Read and search only

 ↑↓ navigate  enter select  escape/ctrl+c cancel

────────────────────────────────────────────────
```

- Use `theme.fg("accent", theme.bold(title))` for a short sentence-case title. Put a useful count or countdown beside it.
- Reserve space for the selection marker on every row. Use `accent` for the selected row, `text` for primary content, `muted` for descriptions, and `dim` for tertiary detail. Keep focus distinct from checked items in multi-select lists.
- Open on the primary list or field. Let cancel back out one level without applying changes. For long lists, consider filtering. While typing, letters such as `j` and `k` belong to the query.
- Show active bindings in navigation, confirm, cancel order. Keep verbs short and consistent. Give commands a description for `/` completion. For commands with arguments, use `getArgumentCompletions` where it helps discovery.

## Status and widgets

Pi sorts footer statuses by key, flattens them into a single line, and truncates the end. Keep each short enough to leave room for others.

A task widget with three rows, a border, and shortcuts that cannot work while the editor owns focus can often shrink to one line when idle.

```text
Tasks 1/3 · next: Write tests
```

Expand when the user needs to act. In a view the user opened, give an empty state a useful next action. For changing results, keep the layout stable where possible. Delay a spinner briefly if fast operations would flash. Use counts or phases when available.

Pair `success`, `warning`, and `error` with clear words or distinct markers. Distinguish partial, cancelled, and failed results. Keep actionable errors available after progress indicators disappear.

## Tool rows

Lead with the tool and target. Use bold `toolTitle` for the name, `accent` for the primary argument, and `toolOutput` for qualifiers or previews. In the collapsed result, put the outcome before a bounded preview.

```text
search_issues "footer status" in personal-skills
5 issues
  #41 Footer hides extension statuses
  #38 Status text wraps in narrow terminals
... (3 more lines, ctrl+o to expand)
```

Show an expansion hint only if there is more to reveal. Distinguish content hidden by the view from permanently truncated results. Keep failures visible even when collapsed. For longer operations, use a muted duration such as `Took 4.2s` when known.

## Text and spacing

- Keep labels near values on wide terminals. Align comparable numbers and include units, such as `12 files` or `1.1MB`.
- Shorten the home directory to `~`. Preserve the filename and enough parent context to tell similar paths apart. Pi’s default truncation marker is `...`.
- Measure styled text and symbols in terminal cells. Avoid alignment that depends on a particular emoji width. Provide ordinary text or symbols when special fonts are unavailable.
