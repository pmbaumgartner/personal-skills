# Visual review

## Read the whole frame

Identify the repeated action and the information it requires. Include the conversation, editor, and neighboring widgets when visible. A screenshot can show an apparent focus marker, but keyboard routing, cancellation, and behavior after resizing need separate evidence.

Compare the space taken by persistent content, padding, borders, titles, and hints with what remains for the task. Look for repeated status badges, nested frames, indistinguishable selected and focused states, and shortcuts unavailable from the current view. Preserve redundant cues that carry meaning without color.

## Test the layout under pressure

Use the user’s actual dimensions first. Where relevant, try a wide window, 80 columns, a split near 60 columns, and a short fullscreen terminal with other widgets visible.

- Check long paths with similar endings, wide characters, combining marks, and styled text. Look for clipped actions, wrapped rows, and shifted columns.
- Drop decorative metadata and secondary fields before hiding the primary action or outcome. Collapse a preview into a detail view if needed. Keep a way to dismiss or recover at the smallest size.
- Compare loading, empty, populated, and error states. Check whether updates shift the prompt or move selection to a different item.

For screenshot-driven changes, compare at matching dimensions and state. Resolve missing content, region sizes, and grouping before tuning borders and glyphs. Explain deliberate differences needed to fit Pi.

For rendering glitches that screenshots miss, `PI_TUI_WRITE_LOG` can capture Pi’s raw terminal output to a file. Use a disposable session with non-sensitive content.

## Report the consequence

Lead with the affected element and what the user loses. For example, “The idle task list takes five rows and leaves two for the conversation. Collapse it to the next task until the picker opens.” Separate observed defects from checks that still require a running session.
