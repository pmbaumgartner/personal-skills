# UI smell audit

Run this after building or when reviewing a screen. For each smell, ask the motivating question first. Cut the element if it fails, unless the brief explicitly asked for it.

## 1. Eyebrows and tactical furniture

- **Smell:** A tiny tracked-out uppercase or monospace label stamped above headings and cards (`01 — FUNCTION, NOT FORM`, `// ACTIVE | 37 UNITS`, `// 02 — CONFIGURATION MODULE`). Numbered markers on non-sequences. `//` prefixes on headings.
- **Question:** Does the heading already say what the section is? Is the content actually a sequence?
- **Fix:** Delete the eyebrow. Use monospace only for genuine code, terminal output, or identifiers, and numbering only for steps or timelines.

## 2. Context leakage

- **Smell:** The UI explains its own stack, architecture, testing, or brief: "Built with Hugo. Written from Neovim.", "All files processed locally in your browser" on an internal tool, "Real services, no mocks", or a client's tagline from the brief. Server or database vocabulary in labels ("Not processed yet", `relation: known` → "Save 3 contacts as known people").
- **Question:** Would the person using this miss the string if it were gone? Does it describe their task or our implementation?
- **Fix:** Delete it, or rewrite it in the person's terms. Keep privacy or locality claims only when they are a real user decision point and the product genuinely needs to make them.

## 3. Pulsing badges and fake telemetry

- **Smell:** Radar dots and `LIVE`, `ACTIVE`, `SYNCED`, `VERIFIED`, or `SYSTEM READY` pills on states that never change, such as an always-active profile or a verified mark on an internal logo.
- **Question:** Is this state exceptional, and can it change while the person is looking?
- **Fix:** Show badges only for non-default or changing states (`Disconnected`, `Error`, `Syncing 3 items`). Animate only an in-flight process.

## 4. Generic palette

- **Smell:** Unprovoked indigo or violet (`#6366f1`, `#8b5cf6`), 135° gradients, aurora blobs, glassmorphism blur, or the counter-default of cream paper, editorial serif, and terracotta.
- **Question:** Where in the subject's world does this color come from?
- **Fix:** Use neutrals plus one deliberate accent from the subject, and flat color unless a gradient carries meaning.

## 5. Card inception and fingernails

- **Smell:** Everything wrapped in `border rounded-xl p-4 shadow-sm`. Cards inside cards. A tab or notch sticking out of the card's top edge. Twelve identical cards in a `repeat(auto-fit, minmax(280px, 1fr))` grid. One radius and one shadow regardless of hierarchy.
- **Question:** Would spacing, a rule, or a type change separate this as well?
- **Fix:** Use whitespace, dividers, and type scale. Give the primary workspace the space and keep secondary detail compact. Use a container only for an independently actionable unit.

## 6. Emoji and icon over-decoration

- **Smell:** `🚀 Fast Performance`, `✨ Smart Workflows`, `💡 Pro Tip`, or an icon on every heading and bullet.
- **Question:** Would someone find or understand this item faster with the icon?
- **Fix:** No emoji in controls or headings. Use one consistent single-weight icon set, and only where it adds clarity.

## 7. Performative copy

- **Smell:** Elevate, supercharge, unleash, streamline, empower, unlock, transform, seamless, intuitive. "It's not just a dashboard — it's your command center." A login screen with several slogans. "Welcome back, Alex! ✨ Ready to unleash today's potential?" A hint beside a button that restates the button. A disabled button labelled with an instruction ("Select items to import").
- **Question:** What does the screen do, said literally?
- **Fix:** Use plain functional nouns and verbs ("Assign bugs, track progress, and ship updates", "Projects", "Open tasks"). Rename a button rather than explaining it. A disabled button keeps its action name.

## 8. The second-order "tasteful AI" look

- **Smell:** Avoiding the SaaS template by landing on the indie-hacker look: cream paper, Fraunces or Playfair with JetBrains Mono, clay or sage accents, `//` headings. The same applies to the broadsheet and dark-minimal-with-acid-accent looks.
- **Question:** Would this design suit any other brief equally well?
- **Fix:** Match the design language to the medium and domain. An inventory tracker shouldn't look like an apothecary catalogue.

## 9. Unmotivated motion

- **Smell:** Parallax for its own sake, a fade-and-slide-up on every section, a hover lift on every card, an animated gradient border.
- **Question:** Does this motion show a state change or direct attention to the next action?
- **Fix:** Keep at most one orchestrated non-user-triggered moment, plus motion that answers the person's actions. Respect `prefers-reduced-motion`.

## Quick pass

- **Motivation:** every animation, gradient, border, and badge communicates state or hierarchy. The red flag is "It looked too plain without it."
- **Eyebrows:** monospace and numbering appear only for real code, identifiers, or sequences.
- **Telemetry:** status appears only for dynamic, critical, or non-default states.
- **Leakage:** copy is about the person's task, not the stack, the tests, or the brief.
- **Voice:** direct, functional nouns and verbs, with no hype vocabulary.
- **Containers:** whitespace and type contrast structure the layout before boxes do.
- **Icons:** one consistent set, only where it adds meaning, and no emoji.
- **Subject:** the palette, type, and hero could not be moved unchanged onto another brief.
- **Floor:** the layout works on mobile, keyboard focus is visible, reduced motion is respected, and contrast passes.
