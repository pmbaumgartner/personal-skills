---
name: pi-ui-design
description: Design, implement, or review terminal UI for Pi coding agent extensions (pi.dev). Use for layout, keyboard interaction, and screenshot refinement of widgets, selectors, overlays, tool rows, footers, and editors.
---

# Pi UI design

Start with what the user does repeatedly and what they need to see while doing it. Inspect the relevant extension, nearby Pi surfaces, and any supplied screenshots. Preserve the user's existing workflow and framework. For a review, report findings. For a requested change, implement the smallest coherent fix.

## Choose where the interaction belongs

- **One decision or input** — Prefer a built-in dialog. For text completed in the prompt, extend autocomplete.
- **Feedback** — Use a notification for an event, a short footer status for passive state, or the working indicator for progress during streaming.
- **Ongoing work** — Use a compact widget near the editor when the information needs to stay visible. Clear it when empty. Every docked row reduces conversation space in fullscreen.
- **Transcript** — Render a tool call and its outcome together. Use a custom entry for persistent UI-only data and a custom message when the model should receive the content.
- **Dedicated interaction** — Use a custom inline view or overlay when the task needs its own layout and input. Replace shared components such as the footer or editor only when their behavior must change.

## Design for the whole workspace

Keep the next action, current focus, and outcome readable without color. Match the active theme and neighboring extensions. For default styling, wording, and examples, use [Pi conventions](references/conventions.md).

Identify who owns input and where focus goes on close. Keep printable keys available to text fields. Preserve selection by item identity when results refresh or reorder. Distinguish dismissing a view from cancelling work or undoing a change.

For implementation or API review, use the relevant sections of [Pi integration](references/pi-integration.md). Check the target project's Pi version and public exports before adopting an API. See [sources](references/sources.md) when checking version differences or refreshing this skill.

## Verify the change

Check the affected states, such as typing, cancellation, late results, reopening, resizing, and theme changes. Exercise focus and host integration in Pi when available. For screenshot comparisons or layout critiques, use [visual review](references/visual-review.md).

Prioritize lost input, hidden information, and broken actions over decoration. Tie each finding or change to an observable consequence. Distinguish what you saw in Pi from what you inferred from code, tests, or a screenshot.
