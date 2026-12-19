---
name: distill
description: Turn a large body of context (a long agent session, a big codebase, one or more long documents, or a mix) into the smallest explanation, plan, decision or handoff that lets a specific reader act correctly. Invoke by name.
disable-model-invocation: true
---

# Distill

Give the reader what they need to understand, decide or act correctly in the situations they will face, and nothing they have to decode or can't use. A short answer that hides a missed requirement is worse than a longer correct one. Measure the cost by the independent things the reader must hold, not by word count.

## 1. What must this reader understand, decide or do?

Name the reader (by default the user, now), what they will do next, and the form that serves it: explanation, plan, decision or handoff. If the request leaves this open and the answer would change, ask one question. Otherwise state your assumption and continue.

## 2. What does the evidence establish, contradict or leave unresolved?

Gather before you compress, in the way the material needs. Work from the material you were given and the tools you actually have. If everything is in the message, read it there and don't go looking for more.

| Material | Gather |
|---|---|
| Long session | Decisions, completed work, failed attempts, outstanding commitments, current state |
| Codebase | Representative behavior traced through callers, implementation, data and failure paths; tests and configuration |
| Several documents | Authority, version, scope, and where the sources disagree |
| A mix | Stated intent against what is implemented and observed |

- **Authority over recency.** An approved decision stands until something with authority replaces it. A later suggestion, a passing remark or code that drifted does not replace it. When sources disagree, say which one governs and why, or that nothing settles it.
- **Frequency is not importance.** One mention of a commitment, deadline, legal or safety constraint, money or an irreversible step can outweigh fifty mentions of routine work.
- **Keep observed facts apart from inferences**, and mark what you only inferred.
- **When the material exceeds one pass,** keep a running list of claims with their locations and of open contradictions, and reread the decisive passages before answering. Say what you covered and what you sampled.

## 3. Which explanation or plan accounts for the evidence with the least total burden?

Burden is everything the reader must hold: concepts, cases, conditions, exceptions, lookups, steps, and work pushed onto someone else.

- Start from the current account, even a plain list or the existing solution. Try a smaller one, such as a rule that generates several cases plus its named exceptions. Remove one condition and look for the first case that breaks.
- Keep the list or the existing solution when compression would make it harder to use. Several independent causes, or "the evidence doesn't settle it", are legitimate answers. Forcing one theme is not.
- Charge for what moved: a short label that hides a lookup table, or a step that hands work to someone else, still costs.
- Separate a pattern that predicts from a cause that explains.

For a plan:

- Check that it addresses the real bottleneck for the person whose outcome matters.
- Compare it with doing nothing, with a capability that already exists, and with a direct local change. Add machinery only where a requirement or a demonstrated need earns it.
- Keep requirements, dependencies, verification and recovery. Simplicity never justifies dropping one.
- Give the smallest sound next step on a credible path to done, sized to the stakes and the cost of undoing it. Name the assumption most likely to overturn the plan and the cheapest way to check it.
- Order cheap checks of what is still unknown (an existing account, a registration, a prior decision, who owns the call) before any step that is hard to undo, such as creating keys or identities, publishing, deleting, spending or contacting people. If the material says something is unknown, the plan starts by finding it out.

## 4. What would break if another detail were removed?

Once you have an account, try to break it. Don't write it to pass tests you chose in advance.

- Apply it to a fresh case on which plausible rival accounts disagree, and to the hardest exception in the material.
- Check each retained claim against its source. Check what you left out against the requirements and commitments from step 2.
- Keep the numbers, thresholds, names and conditions a reader needs to apply a rule to a new case. A rule without its constants can't be applied.
- Then cut whatever no requirement, decision or likely situation needs.

## Write it

- Size the answer to what the reader will do next, not to the size of the material. Every sentence should change what the reader would believe or do. Cut background, the history of how things got here, and detail a pointer covers. The pitfalls, conditions and exceptions the reader will run into are not background: keep each one, stated briefly.
- Lead with the result: the explanation, decision, plan or current state.
- Follow with what decided it and the checks that matter. A handoff also gives outstanding work and blockers. An explanation gives the mechanism and a counterexample. A consequential plan names each check that could stop it.
- Point to sources (file:line, section, timestamp, ticket) where the reader may need to verify, and only where the source supports the claim. Restate what the reader needs without following the pointer.
- Report what you found, not how you searched.
- Use plain words and short sentences, and lists when the content is list-shaped. Leave out this skill's terms and headings unless the user asks about the method.
- Stop when the reader can act.

If the user asked for the work itself, such as an edit or a fix, distill the plan, then do the work within scope and verify it.
