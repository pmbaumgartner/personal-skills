---
name: mdl-focus
description: Use minimum description length (MDL) to focus an idea, judge whether code's structure earns its cost, or sharpen a mental model. Use when asked to extract a core claim from scattered notes, find a rule behind examples, compare explanations, assess whether an abstraction earns its complexity, or apply an MDL lens. Reserve for tasks where the trade between a rule and its exceptions matters. Skip routine summarization, copyediting, and settled implementation unless explicitly requested.
---

# MDL Focus

Ask **what can someone reconstruct from this rule, and what must they still be told?** Give the user a more useful version of their work.

## Compare complete accounts

Use Rissanen’s two-part principle as a guide. For the same observations D under an agreed code, minimize `L(M) + L(D | M)`. Count both the model and what remains to describe once the model is known. Use qualitative comparisons for ordinary reasoning. Report bits only with a specified decodable code or justified probabilistic coding model. Avoid invented scores, and don't use word count or lines of code as a proxy for understanding. Instead, count the independent things a reader must hold to use each account: cases, conditions, flags, exceptions, lookups, and imported concepts. Items that always travel together count once.

1. **Pin down the purpose.** Identify who needs to understand, predict, decide, or change what. Extract concrete cases and constraints from the material. Protect commitments, behavior, safety, and consequential distinctions even if they occur once. State any important assumption. Ask a focused question only if missing information would change the work and you cannot proceed usefully.
2. **Find the recurring structure.** Start with the current account, even if it is just a list. Try a smaller rule that generates several cases. Remove one condition and look for the first case that breaks. If several exceptions have something in common, try a more precise rule or split the cases. Compare on the same evidence, with the same background knowledge.
3. **Charge for what moved.** Include what the reader has to learn, import, remember, configure, or repair elsewhere. A short label can conceal a lookup list. Treat context as shared only if the intended user actually has it when needed. Prefer added complexity when it removes more independent items than it introduces. Keep the list or existing solution if it wins. If the evidence leaves a tie, name what would decide it.
4. **Reconstruct and challenge.** Apply the leading candidate to a concrete case and the hardest relevant exception. Distinguish observed failures from hypothetical ones. Where possible, use a fresh case on which plausible alternatives disagree. Say what result would change the choice. Keep unexplained observations visible.

For example, suppose a café gets busy every weekend and on three extra weekdays. “Weekends and home games” replaces three dates if the staff already have the fixture list. If you have to supply the list too, the apparent saving may disappear. A future weekday game is a fresh case on which the two rules make different predictions.

In code, replacing five request handlers that each validate, log, and respond with a `@handler(schema)` decorator wins when every handler has that shape. If two skip logging and one returns early, the decorator grows flags, and a reader now learns the decorator, its flags, and which handler sets which. That can cost more than the repetition it removed.

## Shape the result to the work

- **Ideas and writing.** Deliver the focused thesis, decision, or rewrite in the user’s voice. Keep the mechanism, strongest evidence, and boundary that changes the conclusion. Check whether a reader could recover the intended action. Separate genuinely different aims if one slogan would erase the choice between them.
- **Code.** Trace the behavior across callers, implementation, data, and failure paths. Identify the invariant and what actually varies. Compare local repetition with the cost of learning and using a shared abstraction, including flags and special cases in callers. Preserve observable contracts. For a review, give a concrete recommendation or diff. For an authorized edit, make it and run the relevant checks. Test supported behavior and safety properties, leaving implementation shape free to change. Report any checks you could not run.
- **Mental models.** Turn a label into a bounded prediction. Give the strongest plausible rival when useful. Find an observation available before the outcome that distinguishes them, then propose a small check. Separate prediction from causation. With sparse evidence, offer a provisional hypothesis and keep uncertainty explicit.

## Keep the answer focused

Lead with the usable result in the requested format: the thesis, rule, recommendation, or diff. Follow it with the trade-off that decided it and the most useful check, in as little space as the task allows. The comparisons guide the work; they don't belong in the answer. Leave out MDL terms, description lengths, and the method's steps and headings unless the user asked about the method.
