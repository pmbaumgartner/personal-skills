# Lenses

## Primary lenses

Run each of these briefly against the project. Each names a kind of idea that projects repeatedly miss while the evidence for it sits in plain view. Most produce nothing for a given project; one or two usually produce the best candidates.

### Comparable work

How do the best comparable products, tools, or projects solve this problem? Is there a name for the pattern being built? A name leads to prior art, known pitfalls, and existing implementations. How do projects like this usually turn out, and what separates the ones that work?

Look especially when the project designs its approach from first principles in a domain where others have shipped for years.

### Who already owns it

Which part being built does the platform, an upstream project, a standard library, or a maintained package already provide? Building on it usually beats forking, wrapping, or hand-rolling an equivalent.

Ask the same of rules: is a piece of logic the platform's contract, this project's own concern, or someone's personal convention leaking into a component that should stay neutral?

### Decisive check first

Which premise, if wrong, would invalidate the most work? What is the cheapest run that could confirm or kill it, on real inputs at the scale that matters? What is the most the planned work could possibly gain? Ceiling arithmetic, such as the share of total time a stage takes, can rule out a large build in minutes.

Check whether existing evidence already answers the question: research notes, benchmarks, profiler output, or an earlier review.

### Feedback on the real thing

How long from a change to seeing its effect? Does that loop exercise what users actually get, under conditions like theirs, or a stand-in such as a different build, toy data, or a synthetic harness?

What does someone check by eye again and again that could be checked automatically? What can't the builders see while it runs? Debug views, the ability to jump straight to any state, and logs often save more time than features.

### The core model

What is the canonical data, in what units or frame of reference, and where is it stored? Do the chosen libraries and formats provide what the model needs, or does the project rebuild it around them? A run of bugs that share a shape, or conversion code in many places, often traces back to one model mismatch.

### Fewer dimensions

List the concepts the project names: its types, modes, options, commands, states, and special cases. Which of them vary together, or differ only by a parameter? Is there a smaller set that would generate all of them, the way a few principal components can account for most of the variation across many measurements? Projects accumulate distinctions one decision at a time, so the idea often carries more variation than it needs, and each extra distinction costs code, documentation, and a choice the user has to make.

The useful reframe here is not a cleanup but a different way of understanding the thing, under which several current concepts are instances of one and some current problems stop existing. Test it by deriving the existing cases from the smaller set. It is real if the cases that matter fall out and the ones that don't are ones nobody relies on. It is not if it only renames the parts, quietly drops cases users depend on, or needs exceptions bolted back on.

A fresh reader sees every concept but only some of the cases, so simplifications look better from outside than they are. Before proposing one, collect the cases from tests, issues, and history: a distinction added in response to a bug or a user request is paying for a case. Concepts that match the field's established vocabulary are cheap for the people who use them. When every concept pays for cases you can point to, the current frame may already be the simple version; say so and name what each concept is paying for.

### Stated intent against what exists

Compare the written goal, audience, and principles with what is built and planned. Plans drift from goals as they are split into tasks, so check the plan against the goal, not the tasks against the plan.

Look for written constraints that nothing enforces, warnings in earlier documents that later work overrode, and work that serves no stated goal. Also ask whether the current definition of success is the one actually wanted.

### Build it today

Ignoring the history, what would you build for this goal now? Which feature, layer, or dependency isn't earning its keep? Frames inherited from a fork, a template, a prototype, or an earlier version of the goal are the usual culprits.

## Other moves

Use these when the candidates still cluster in one area.

- **First use.** Walk through the first few minutes for someone new. Where is the first moment it is good? How do they find it at all?
- **Bright spots.** What already works best? Could more be built on it?
- **Extremes.** Double or halve a key quantity. What if the scale, audience, or duration were ten times larger or smaller?
- **Consider the opposite.** Assume the central assumption is false. What would follow?
- **Drop a constraint.** Which constraints are self-imposed or inherited rather than required?
- **Outside the frame.** Who or what is absent from the problem statement? Restate the project as an activity, and ask which other fields do that activity and what they know.

## Interactive and creative work

For games, tools people play with, and other work judged by how it feels:

- **Core before content.** Has the core interaction been made usable and tested before content and polish were added? Polish can hide a weak core.
- **Tuning.** Can values be changed without a rebuild? Double or halve a value rather than nudging it, to learn whether it matters.
- **Verbs and nouns.** Does the design give people something new to do, or only new things to look at?
- **Discovery.** How does someone encounter the new content in ordinary use, and why would they go there?
- **Watch.** Watch someone use it without explaining; what they do tells more than what they say.
