---
name: fresh-eyes
description: Step back from a project's current concepts and find the one or two things it isn't thinking about that would make it much easier to build or much better to use. Use when asked what a project is missing or overlooking, for fresh eyes on it, or to break out of tunnel vision, especially before a plan becomes tasks or a long autonomous run.
disable-model-invocation: true
---

# Fresh eyes

Find the one or two things this project isn't thinking about that would most improve how it gets built or how good the result is. The people working on it have converged on their current concepts, and whatever lies outside those concepts has stopped being visible to them. You arrive without that history. That is the asset: protect it until you have formed your own view.

This pays off most before a plan turns into tasks or a long autonomous run. Costly detours usually start from a premise nobody re-examined once work began, and they get more expensive with every step built on it.

Look for opportunities and reframes, not risks or code-review findings. Removing something, replacing it, or building on someone else's work counts as much as adding something. Often the best result of a fresh look is a simpler understanding rather than a new piece: a different way of seeing the same idea in which several of its concepts turn out to be one. Advice alone does not authorize edits.

## 1. Find the goal before reading the plan

Learn what the project is for and who it is for: the user's request, the README or project description, and the thing itself when it is cheap to run or look at. Stop there for now; detailed plans, design docs, and the backlog come in step 2.

Restate the goal one level above the project's own words, as an activity rather than an artifact. "A recipe app" becomes "help someone decide what to cook tonight with what they already have". Name who experiences the result and who builds it.

The real goal and the measure of success often live only in the user's head: the repo describes the component being built, not the decision or task it exists to serve, or the benchmark it must beat. If you cannot recover the goal and its measure from the request and artifacts with confidence, ask one question before going further. A misread goal invalidates everything after it.

Then briefly sketch, for yourself, what a strong version of this would have and how you would expect someone to develop it efficiently. Do this before seeing their solution: designers shown an existing solution tend to copy its features, including its flaws.

## 2. Map the current frame

Now read where the project's thinking is recorded. Look past the README and the current tree:

- **Plans, design docs, and research notes**, including untracked or gitignored planning folders. Read research logs and benchmarks for findings that contradict the current direction; such findings are often recorded and then ignored.
- **Open work and decision records** in the issue tracker. An issue titled "Decide how to migrate to X" has already settled that X is right; test that premise, not just the next step.
- **Git history.** `git log --stat` shows what was built and then removed. Unmerged branches hold parked or abandoned directions. Docs deleted from the tree may survive in history.
- **Past agent sessions** for the project, when available (for example through a session-archive tool or the agent harness's own session storage). The user's messages show the real goal, the reasons behind decisions, and ideas already tried or rejected, which rarely reach the repo. Sample them rather than reading whole transcripts.

Write down, for yourself, the current concepts in a few lines and the assumptions they treat as settled: what the thing is, what makes it good, how it gets built and checked, what is out of scope.

Note how the work actually goes: how long it takes to go from a change to seeing its effect, what is done by hand, what keeps breaking, what was tried and abandoned.

Where your sketch and their frame diverge is a first source of candidates. Where they agree is not evidence that either is right.

## 3. Go wide

Generate 10 to 15 candidates before judging any. Include ones that seem unlikely: the first ideas to arrive are the typical ones, and the project has probably had the typical ones already. Cover both sides of the question:

- **Building it**: what would make development faster, cheaper, or better informed.
- **The result**: what would make it better for the people who use it.

Read [Lenses](references/lenses.md) and run its primary lenses against the project. They name the kinds of idea tunnel vision most often hides: how comparable work solves the problem, what something else already owns, the check that could settle a premise, whether the feedback loop exercises the real thing, the core model, whether fewer concepts would cover the same ground, stated intent against what exists, and what you would build today. Use its other moves when the candidates still cluster in one area.

## 4. Cut to one or two

Drop a candidate when it is:

- **Generic**: it would apply to any project ("add tests", "get feedback") and you cannot say concretely what it means here.
- **Already known**: it is in the plan or backlog, or history shows it was tried or rejected for a reason.
- **Unchecked**: it rests on a fact you could verify (does the API exist, is hot reload already set up). Check it, then keep or drop it.
- **Overriding unwritten intent**: it reverses a choice that looks deliberate but isn't written down, such as a visual style, a density, or a scope limit. Name the missing statement of intent instead, and let the user settle it.

Rank the survivors by payoff toward the restated goal against the cost of trying them. Estimate cost from how fast work actually goes in this project (commit history shows the pace), not from habit: overestimating what a replacement would cost is a common way the current frame survives. Prefer the candidate that changes the most downstream work; between comparable candidates, prefer one that changes the frame over a tweak inside it, and a frame that accounts for what exists with fewer concepts over one that adds to them. Keep one or two.

If nothing clears the bar, say the current frame looks sound and name the closest candidate. Do not invent a blind spot to have something to say.

## Report

Open with one line restating the goal as you read it, so the user can correct a misreading that would invalidate everything after it. Then, for each item:

- **What we're missing**: one sentence.
- **Why it was hard to see**: the assumption or concept that hid it.
- **Why it pays off**: tied to the goal, with the evidence (files, observations, checks you ran). For a simplification, name the concepts it merges or makes unnecessary.
- **Cheapest way to test it**: a concrete first step and the result that would confirm or kill it.

Optionally end with one line naming two or three runners-up. Keep the whole report under a page and leave out the rest of the candidate list. A reframe that changes the goal or scope is a proposal; the choice is the user's.

For background on why the steps are ordered this way, see [Sources](references/sources.md). Ordinary use does not require it.
