---
name: frontend-design-plus
description: Design, build, restyle, or review web frontends (landing pages, apps, dashboards, components) with a visual direction drawn from the subject and without the tells of generated UI, such as purple gradients, eyebrow labels, fake status badges, card grids, emoji headings, marketing copy, and implementation details leaking into the interface. Use when creating new UI, reshaping an existing one, or auditing a screen for AI-generated design smells. Excludes terminal UIs.
---

# Frontend Design Plus

Every visual and verbal element is a move that must be motivated: it orients the person, communicates state, shows hierarchy, or reduces friction. Cut anything that doesn't. Within that discipline, give each brief its own point of view, drawn from its subject rather than from the defaults you would bring to any project.

Work like the design lead of a studio whose clients have already rejected templated proposals. Make deliberate, opinionated choices about palette, type, layout, and copy that belong to this brief, and take an aesthetic risk where the brief justifies it. Spend that boldness in one place.

## Start from the subject and the surface

Identify the subject, the audience, and the screen's primary job. If the brief does not say, propose one concrete answer. Confirm it before a large build; for a small task, state the assumption and continue. The subject's industry, materials, and vernacular are where distinctive choices come from: a toy for 8–11-year-olds and a dashboard for financial analysts should look nothing alike. Use the brief's real content throughout.

Decide which kind of surface you are building:

- **Expressive surfaces** (landing pages, portfolios, campaigns, editorial pages): the subject's world drives the identity. Open with its most characteristic thing in the most fitting form: a headline, an image, an animation, a live demo, or an interaction. A big number with a small label, supporting stats, and a gradient accent is the default hero; use it only when it is truly the best option.
- **Working surfaces** (apps, dashboards, settings, internal tools): the person's task drives the layout. Make the primary workspace large and give secondary details less room; an asymmetric layout often shows that priority best. Express identity through type, color, and a few details, not decoration.

In an existing product, inherit its tokens, components, and voice. Don't restyle what you weren't asked to change. Distinctiveness applies only to the axes the brief and the product leave free. Where the brief pins down a visual direction, follow it exactly, even when it asks for one of the defaults below.

## Why generated UI looks generated

- **Convergence on the mean.** Without constraints, choices drift to the average of the template sites, tutorials, and Dribbble shots in the training data.
- **Rewarded flamboyance.** Hasty raters reward output that looks high-effort at a glance, so badges, glows, and enthusiastic copy beat quiet function.
- **Context leakage.** Words in the prompt are not words for the user. "Make it run client-side" becomes a "100% client-side processing" banner, and the brief's tagline becomes the page's heading.

Each cause has a habit that counters it. Check the defaults below against your plan, ask what each flourish communicates, and read every string from the user's point of view.

## Defaults not to spend freedom on

These recur whatever the subject. Each one is legitimate when the brief or the content calls for it, but none should be a default.

1. **SaaS template.** Indigo or violet primary (`#6366f1`, `#8b5cf6`), 135° gradients, blurred aurora blobs, glassmorphism, Inter, a three-column feature grid, and content cut into identical rounded cards with one radius and the same soft shadow (`rgba(0,0,0,.1)`).
2. **The "tasteful" counter-default.** Warm cream paper (near `#F4F1EA` or `#FBF9F5`), a high-contrast editorial serif (Fraunces, Playfair, Cormorant) paired with JetBrains Mono, and a terracotta, clay, or sage accent. `#D97757` is Anthropic's Claude accent, so on someone else's brief it reads as a tell.
3. **Dark minimal.** Near-black background with one acid-green or vermilion accent.
4. **Broadsheet.** Hairline rules, zero border-radius, and dense newspaper-like columns.
5. **Template chrome.**
   - A tracked-out uppercase or monospace eyebrow above every heading (`01 — OVERVIEW`, `// SYSTEM STATUS`).
   - Numbered markers on content that isn't a sequence.
   - Labels built as `WORD — fragment`, and meta strings joined with middle dots (`A · B · C`).
   - A monospace face for small data labels, and all-caps labels generally.
   - Tinted near-black (`#0B0B0B`, `#111`) standing in for black.
   - A `→` appended to link and button text.
   - One word of a headline set in italic, bold, or a different color.
6. **Unmotivated motion and fake telemetry.** Parallax, a fade-and-slide-up on every section, a hover lift on every card, pulsing dots, and `LIVE`, `ACTIVE`, `VERIFIED`, or `SYSTEM READY` badges on state that never changes.
7. **Emoji as iconography** in headings, navigation, and buttons (`🚀 Fast`, `✨ Smart`).

Avoiding one default by landing on another is still a default. Grounding the design in its subject keeps you out of all of them.

## Process: plan, check the plan, build, critique

Scale the process to the task: a new page gets the full process, while a button fix only needs the critique.

1. **Plan.** Write a compact token system before writing code.
   - Color: 4–6 named hex values.
   - Type: the typefaces and their roles.
   - Layout: a concept in one-sentence prose plus an ASCII wireframe, with alignment (left, centered, justified).
   - Principles: what makes this design specific to this brief, including the one bold element.
2. **Check the plan.** Picture the plan you would produce for a similar brief. Where yours matches it or a default above, revise that part. Say what you changed and why.
3. **Build** from the revised plan. Watch selector specificity, because type selectors (`.section`) and element selectors (`.cta`) easily cancel each other's padding and margins. Meet the quality floor without mentioning it in the UI:
   - responsive down to mobile;
   - semantic HTML and visible keyboard focus;
   - `prefers-reduced-motion` respected;
   - accessible contrast and a harmonious palette.
4. **Critique.** Render the result and look at it at desktop and mobile widths whenever the environment allows; a screenshot catches what source reading misses. Run the audit in [ui-smells.md](references/ui-smells.md). Then follow Chanel's advice: before leaving the house, remove one accessory. Never claim a visual check you didn't perform.

## Visual principles

**Typography carries the personality.** Use one family or two, and if two, make them clearly distinct. Choose typefaces for this brief, not the ones you would reach for on any project. Set a clear scale with deliberate weights, widths, and spacing, following *The Elements of Typographic Style*. Keep lines under about 80 characters. Serif body text can run slightly longer and needs slightly more line-height than sans-serif. When type is the headline or a visual element, make the treatment part of the design rather than a neutral container.

**Color comes from the subject.** Ground the palette in neutrals with a deliberate accent from the subject's world. Use a flat, confident color wherever a gradient wouldn't mean anything.

**Structure is information.** Borders, numbering, eyebrows, dividers, labels, and badges encode facts about the content. Before adding one, name the fact it encodes. Separate content with spacing, type scale, and rules before reaching for containers. Never nest cards inside cards, and don't use the "fingernail" tab sticking out of a card's top edge.

**State is shown only when it is news.** Badges and status pills are for exceptional or changing states (`Disconnected`, `Sync failed`, `Syncing 3 items`). Don't badge a normal, permanent state. Animate a status only while a background process is actually running.

**Motion needs a motive.** An unmotivated camera move in film is the director showing off, and the same is true of motion in an interface. Use non-user-triggered motion sparingly and only to draw attention: one orchestrated moment, such as a single load sequence or reveal, lands better than scattered effects. Motion that answers the person's action (opening, expanding, confirming) is welcome when it shows what changed.

**Icons must add clarity.** Use one consistent, single-weight set (such as Lucide, Phosphor, or Heroicons), and only where an icon makes an item easier to understand. Don't use emoji in controls or headings.

## Words

Words appear in an interface only to make it easier to understand and use. Write copy with the same restraint as the layout, and decide what the screen needs to say before writing anything.

- **Read every string from the person's seat.** Delete anything about the build tool, architecture, framework, test strategy, the brief's wording, or your instructions ("Built with Hugo", "Processed locally in your browser", "Real services, no mocks", "One campus. One app."). Describe the person's state, not the server's: "Your upload is in the queue" usually just means "Uploading". Don't turn field names into labels; `relation: known` should not become "Save 3 contacts as known people".
- **Name things by what users understand.** People manage notifications, not webhook config. Being specific and plain beats being clever.
- **Use literal language, not a sales pitch.** Avoid elevate, supercharge, unleash, streamline, empower, unlock, transform, seamless, and intuitive. Avoid "It's not just X — it's Y". Utility screens need no slogans: a login screen says "Sign in", and a dashboard heading says "Projects".
- **Let the action's name explain it.** A CTA says what happens ("Save changes", not "Submit"), and the action keeps that verb through the flow: "Publish" produces "Published". If a button needs a sentence of explanation beside it, rename the button and delete the sentence. A disabled button keeps its action label. Show what is missing near it instead of renaming the button to an instruction ("Select items to import").
- **Errors give direction.** Say what happened and how to fix it, without apologizing or being vague. An empty state invites the next action.
- **Default to the plain voice.** Use active voice, sentence case, and no filler, matched to the brand and audience. Each written element does exactly one job.

## Reviewing an existing UI

Use the audit in [ui-smells.md](references/ui-smells.md). Rank findings by consequence: broken function or accessibility first, then misleading state or copy, then visual smells. For each finding, name the element, the smell, what it costs the user, and the smallest coherent fix. Report what you looked at (screenshots, a running page, or source only) and what you didn't verify.

If a design choice exists only to show that its maker knew how to make it, delete it.
