---
name: test-audit-lite
description: "Quickly audit tests in a diff, file, directory, or suite for stale, brittle, or redundant checks to cut or rewrite. Find groups worth replacing with a property-based test and repeated setup worth sharing. Excludes missing coverage and independent verification of expected behavior."
disable-model-invocation: true
---

# Test Audit Lite

Look for cuts first. For each test, assertion, or parameter case, ask **what plausible bug in currently supported behavior could slip past the remaining tests if we dropped this?** If you can't name one, propose a cut or a smaller check.

Raise a plausible cut for review when you can point to concrete evidence. If a quick check leaves a factual question open, say what would change the recommendation. Don't invent future requirements or hypothetical callers to justify keeping a test.

## Supported behavior

**Behavior** is an effect observable from outside the unit: return values, errors, output, side effects, and persisted or exchanged data. Internal steps, call order, and intermediate state are not behavior.

Look for **support** in the user's requirements, documentation (README, docs, doctests, examples), interface declarations (names, types, docstrings, help text, schemas), or a current consumer that relies on the behavior. Neither the implementation nor the test itself establishes support. Git history, changelogs, and PR descriptions can establish that behavior was removed or deprecated.

Exact output is behavior when the format is the contract: CLI output that scripts parse, serialized schemas, wire formats, error codes. Fakes of coarse system boundaries (network, clock, filesystem, physics, external services) are fine when they compute results from arranged state the way the real boundary does. Stand-ins for the project's own code usually are not, and they don't always look like mocks: a same-named class compiled in place of the source has no `mock` or `patch` anywhere.

A boundary mock permits a test; it doesn't make the test valuable. Test the decision, not each forwarding layer. An assertion that an argument the test supplied reaches a dependency unchanged is Pins implementation, even when the dependency is external, unless that mapping is itself a stated contract. Keep boundary assertions that verify a choice or transformation the unit makes, or a required protocol detail. Passing `at_least_once=True` to a wrapper and asserting the pipeline client receives `True` tests forwarding; building a streaming intake and asserting its sink selects at-least-once delivery, while batch keeps exactly-once, tests policy.

## Labels

| Label | What the test does | Default action |
| --- | --- | --- |
| Vacuous | Can't fail when the behavior breaks: no meaningful assertion, asserts only type or non-None, asserts what a mock was configured to return, patches the unit under test, recomputes the expected value with the code's own logic, swallows failures (`raises(Exception)`, broad `except`), or arranges a setup element its outcome supposedly hinges on (an obstacle, a crowd, a flag) but still passes without it | Delete, or rewrite if it's the only test of supported behavior |
| Pins implementation | Asserts internal calls, call order, private helpers, mock call counts or arguments on internal collaborators, or intermediate state, restates source constants, defaults, or tables, or checks only that an argument the test supplied passes through to a dependency | Rewrite against the behavior, or delete |
| Faked own code | Replaces project code with a test-side stand-in: a same-named class compiled in place of the source, or a patch or module mock of a project module, where the real code could run with the existing boundary fakes | Use the real code; keep a stand-in only for code that pulls in a heavy dependency the tests can't build, with only the members the tests need |
| Scripted boundary | A boundary fake returns per-test canned results instead of computing them from arranged state (a query fake that returns "hit" whatever the geometry, a clock that jumps on request mid-call), so the test can assert outcomes no real input produces | Arrange real inputs to a shared fake that computes results the way the real boundary does; script only failures the real boundary can't be made to produce |
| Overly precise | Asserts more than is specified: exact human-readable messages, full snapshots or reprs, unspecified ordering, incidental formatting or whitespace, exact floats or timestamps | Loosen to the specified property |
| Legacy | Keeps a compatibility path alive (alias, re-export, old input form, shim, migration) or insists removed behavior stays absent (old flag errors, old route returns 404) without a contract requiring rejection | Propose deleting the test and any surviving obsolete implementation together. Keep coverage of compatibility still promised or relied on |
| Artifact check | Asserts that files, names, or layout exist or stay gone, or inspects source, docs, or generated text instead of running behavior | Delete |
| Not ours | Tests a language guarantee or behavior owned entirely by a third-party package | Delete |
| Redundant | Another test or a type-system guarantee catches the same bugs, including parametrized cases in the same equivalence class | Delete, citing the retained coverage. Trim cases that exercise the same decision without testing a distinct boundary or failure |
| Property replacement | Several useful examples check one supported rule across varying inputs | Replace the group with one generated check if it simplifies the suite and preserves the distinct bugs those examples catch |
| Disabled | Permanently skipped, xfailed, commented out, or skipped under a condition that never holds in CI | Delete; fix only if it covers supported behavior nothing else does |
| Unspecified behavior | Asserts edge-case behavior, often rejection of input, that nothing outside the tests states or relies on, and that crosses no security or safety boundary | Delete |
| Duplicated setup | Surviving tests repeat the same data construction, boundary fakes, setup and teardown, or assertion sequence, or several test files define the same fake or stand-in, especially with differing behavior | Extract a fixture, builder, helper, or one shared double, reusing existing ones first |
| Unclear intent | The evidence conflicts on whether the behavior is supported | Ask, stating your best guess |

Prefer deletion over rewriting when retained tests cover the behavior. In mixed tests, cut individual assertions (keep the result, drop the `_normalize` call check). Loosen or fold a useful assertion into a surviving test before proposing a rewrite.

Use Unclear intent only for conflicting evidence. If nothing outside the tests states or relies on a behavior, it is unsupported.

Share setup among surviving tests when it appears three or more times or is long enough to hide what the test checks. Keep the inputs and expected values that explain a test visible in the test. Don't share mutable state between tests or build helpers around mocks of internal collaborators. Report repetition in other files only when a search confirms it.

## Workflow

1. **Scope.** When the user invokes `$test-audit-lite` or `/test-audit-lite` without arguments or accompanying text, audit **all tests in the current project**. Otherwise, follow the user's requested scope. If they provide text but leave the scope open, audit tests added or changed on the current branch against its base. If there are no such tests, ask which tests to audit.
2. **Read.** Start with the tests. Trace their setup, doubles, fixtures, and assertions into today's code and the intent behind it. Check whichever of these apply:

   - **Overlap.** Group tests by the decision or outcome they exercise, across different names and helpers. Look for stronger tests that include narrower checks. Use nearby tests outside the requested scope only as evidence. Pick the clearest set to keep so cuts never rely on each other.
   - **Redundancy.** Catching one shared bug only establishes overlap. Try to find a plausible mistake the proposed cuts would let through. For example, replacing `>=` with `==` passes checks at and just below a threshold. A case above it catches the bug.
   - **Doubles.** Search the test directories for definitions that shadow source: classes, functions, or modules with the same name as project code, patches or module mocks targeting project modules (`mock.patch("pkg.`, `jest.mock('./`), and the same fake defined in more than one file. For each stand-in, read the real code's dependencies to judge whether it could run instead. For each boundary fake, check whether it computes results from arranged state or returns what each test asks for.
   - **Call-argument assertions.** Ask whether the unit chooses or transforms the value, or the test supplies the answer and watches it pass through. That a dropped argument would fail the test doesn't justify a forwarding test.
   - **Scenario tests.** Check whether the test can pass for the wrong reason. A missing file can hide a broken access check. Identical outputs can hide swapped records. A resize can cancel a click even if reloading no longer does. Isolate the intended cause. In a scratch copy, remove the decisive setup element or disable just the behavior in question. If the test still passes, identify what it actually protects and whether that's already covered.
   - **Possible Legacy or Artifact checks.** Check what still exists, what docs or history say, and who still depends on it. Look for alternate names and old input paths even when the test name gives no hint. Check consumers such as scripts before proposing removal.
   - **Repeated examples.** After pruning, if several cases vary the data under one rule, read [Replacing examples with a property](references/property-replacements.md). Compare a generated test with a short table and any property already in the suite.
   - **Repeated setup.** Look for repeated data construction, fakes, and assertion sequences in the remaining tests. Check for existing fixtures and helpers first.

   For large scopes, search throughout for doubles, mock calls, snapshots, skips, xfails, source or file checks, compatibility names, exact messages, and tables or loops of examples. Group repeated hits by pattern and sample across groups and unmatched tests. Check each case before recommending a group deletion or replacement.
3. **Recommend.** In chat, number the proposed changes, most valuable first. Include plausible cuts with their remaining uncertainty. Keep each short enough to accept or reject at a glance:

   ```
   1. tests/test_parser.py:42 test_parse_calls_tokenizer (Pins implementation)
      Delete. Asserts `_tokenize` is called once; test_parse_nested already covers the parsed result.
   2. tests/test_cli.py:88 test_old_flag_alias (Legacy)
      Delete with the `--out` alias in cli.py:31. Only this test uses it. Docs promise `--output`.
   ```

   Give `path:line`, the test, the label, the change, and why. For overlap, cite the surviving assertion and the bug it catches. Name anything the change would leave unused, including fixtures, helpers, test data, snapshots, and production seams such as exported private functions or test-only parameters. Mention a coverage gap only when a recommendation would leave supported behavior untested. End with one line on scope, sampling method if used, and how many reviewed tests were fine. Ask which to apply. The user can accept, reject, or change each one by number.
4. **Apply.** Apply only what the user accepts, as they changed it. Resolve open factual checks before cutting.

   - Check overlapping cuts together. Verify the cited assertions survive the accepted changes. If in doubt, try a bug specific to the cut in a scratch copy with all the accepted cuts in place. If you used a deliberate bug to justify a rewrite, replay it against the replacement. Keep any check whose distinct bug would now slip through and explain why.
   - Rename trimmed tests to match what they still check. When removing legacy behavior, delete its implementation, types, exports, and docs along with the tests. Delete named fixtures, helpers, test data, snapshots, and test-only seams that the accepted changes leave unused.
   - Run the affected tests and appropriate checks. Summarize what was deleted, what was rewritten, and the net change in lines for the audit edits when measurable.

## Rules

- Leave the user's tests and code unchanged until step 4. Run experiments in a scratch copy.
- Don't write a report file.
- Don't spawn subagents or run the full suite unless the user expands the scope.
- Don't hunt for missing coverage or general defects; report a defect only if you happen to confirm one.
