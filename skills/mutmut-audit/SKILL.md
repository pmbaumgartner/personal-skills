---
name: mutmut-audit
description: "Run a bounded Python mutation audit with mutmut. Find test gaps, tests that protect defects, and behavior worth simplifying or retiring. Use for Python mutation testing or to assess whether mutmut is worth adopting."
disable-model-invocation: true
---

# Mutmut Audit

Find regressions existing tests miss and assess the cost of finding them. Even when every mutant is killed, ask whether the behavior is correct and worth keeping. A test can kill a mutant by rejecting a correct fix.

Recommend focused test improvements and flag meaningful simplifications for the user's decision. Leave production code, tests, dependencies, configuration and CI unchanged unless the user requests changes. Run experiments only in scratch copies.

## Bound the experiment and confirm the code is supported

- Agree or infer a proportionate source/test scope and wall-time budget from the request. Start with a small meaningful module or subsystem and its relevant existing tests; expand only if it helps the question. Prefer the coverage-and-sampling first pass ("Get the cheap signal first") to mutating everything. State exclusions and any sampling policy.
- Allocate that budget before running: a useful starting point is 20% setup/baseline, 40% mutation execution, and 40% triage/independent verification. Adjust to measured costs, but reserve verification time before expanding or resuming a campaign. Distinguish the overall audit budget, the cumulative campaign budget (including diagnostics and resumes), and each command's timeout. A command timeout is not permission to restart its budget.
- Run `uvx vulture <package-source-dir>` on source alone so test calls don't hide potentially unused code. Check leads against exports, entry points, docs and non-test callers. Public attributes, framework callbacks and dynamic dispatch can hide real uses. Exclude code with no apparent product consumer from the campaign or label its support unresolved. Retain it as a possible simplification.
- **Before inspecting tests, test diffs, history, coverage or mutation results**, trace one operation from input to the first use of its result. Prefer a previously audited module in scope. Look for work nobody uses, options that lead to the same outcome, or a workaround whose trigger may be gone.
  - In a brief note outside the checkout, record up to three concrete inputs and expected outcomes, even if there is nothing to simplify. Cite the current rule or independent calculation that settles each case. Favor boundaries, units, defaults and error handling. Leave unclear cases open.
  - Compare a few plausible cuts. For each, name the recurring work or maintenance cost, who would notice the change and the strongest reason to keep it.
  - Choose one cut where a check within budget could change the decision. Skip the cut if none fits. Record what would change, what must still work and a concrete bug that would break it. Cite intent from requirements, docs or the interface. The implementation and tests alone cannot establish intent. Record callers and stored or exchanged data separately as evidence of impact.
  - Freeze the note before reading or running tests. Record later corrections separately. If already exposed, use a fresh reviewer when available. Give them only the scope, the user's stated requirements and a test-free copy. Otherwise disclose the exposure and avoid claiming a blind assessment.
- After the freeze, check the strongest reason to keep the behavior against current entry points and relevant history. Look for a change that removed the original need. Check whether external integrations, saved data or recovery paths still depend on it.
- For a branch or diff audit, find the real parent: check which local branches already contain the branch's commits, not only the default branch. Map changed lines to function names and pass them to `mutmut run` as patterns. Also list assertions and tests the diff deletes, and state the contract each guarded; a manual mutant (below) shows whether anything still guards it. Assertions dropped because their patch target moved are a common silent loss.
- Record the source revision and working-tree state. Preserve relevant uncommitted source when making the copy; disclose that provenance rather than describing it as a clean commit snapshot.

## Isolate the copy and environment

- Run in a disposable copy (for a clean tree, `git archive HEAD | tar -x -C <copy>`), with experiment configuration, generated mutants and logs outside tracked source. Mutmut writes a `mutants/` tree and caches results. Never apply a mutant to the user's source checkout merely to investigate it.
- `cd` into the copy in every command that runs mutmut or pytest; agent shells may reset the working directory between calls. Mutmut resolves configuration and writes `mutants/` relative to the current directory, so a call from the user's checkout can write there.
- Use a temporary environment with the project's test dependencies. Install mutmut from a directory outside the project: workspace settings such as `exclude-newer` or constraints can silently pin an old release. Check the installed version's help/configuration rather than assuming flags or result categories across releases. Baseline and mutant tests must use the same dependency versions.
- Do not share writable dependency directories with the original environment. Never populate a scratch virtualenv by symlinking the original environment's site-packages directories or package directories. A package installer can follow those links and modify the original environment. A different virtualenv path does not establish isolation.
- Install dependencies into real scratch directories. Before running any installer, verify that the target interpreter, installation directories, and existing package-directory symlinks do not resolve into the original environment. If safe dependency isolation cannot be established within the setup budget, stop and report the blocker.
- If setup modifies the original environment, stop the experiment. Report the incident and verify recovery before continuing. Matching RECORD hashes is insufficient: also check for newly added, unrecorded files and active native extensions.
- Do not leave the package under test installed, editable or otherwise: an installed copy can shadow `mutants/src`. Install its dependencies (installing the project and then uninstalling only the package is a quick way), and import the package through pytest's path settings in the copy.
- Before the baseline, find tests that need installed distribution metadata (`importlib.metadata.version(...)`, entry points) or that start Python subprocesses (`subprocess`, `sys.executable`, worker pools). Without an installed package these fail, and subprocesses may not inherit the mutant or the import path. Deselect them with disclosure, or handle them deliberately; do not count their failures as kills.
- Find tests that share an external resource (a database, fixed ports or paths). Mutmut runs `pytest.main` in each forked child, so per-session setup such as pytest-django's test database collides across parallel children. Leave these tests out of the campaign with disclosure and use them during verification.
- Native extensions may be copied only when interpreter/platform compatibility and their provenance are understood. An untracked build artifact older than the latest native-source change is stale; build inside the copy instead (with a scratch `CARGO_TARGET_DIR` or equivalent) and record build time. Python-layer mutations do not assess native code.
- Record import locations to confirm the baseline and mutant processes load the isolated package, not the original checkout or an unrelated installed distribution.

## Configure and establish the baseline

Put explicit mutmut configuration in the copy (`source_paths`, `only_mutate`, test selection): automatic source discovery may fail on nonstandard layouts. [references/mutmut-3x.md](references/mutmut-3x.md) has a configuration example, the fix for package roots other than `src/` (including mixed Python/native layouts), command shapes, how "no tests" statuses arise, how to activate one mutant by hand, cache/resume behavior, and how to prepare `mutants/` for full-suite runs. Read it before configuring; check each detail against the installed version.

Keep the project's normal pytest settings unless there is a demonstrated isolation problem.

Run the selected tests unmutated before the campaign. Save the command, pass/skip/deselect counts and wall time. An unsuccessful baseline is a blocker, not mutation evidence; diagnose it before proceeding.

After a passing baseline, check the frozen examples against the original through the public interface. Run these probes separately from the campaign tests. Investigate mismatches even if no mutant covers the case.

Note host load (e.g. load average against CPU count) with the baseline. On a shared or busy machine, measure the baseline twice: wall time that drifts between runs predicts mutant timeouts, and tests built on sleeps, deadlines or concurrency can fail under load for reasons unrelated to the mutant. Treat kills and timeouts that come only from such tests as weak evidence, and lower worker count if the baseline slows markedly.

**Confirm that mutants activate before spending the campaign budget.** For each place the code under test runs (the test process, and any thread, forked child, subprocess or worker pool the product uses), pick one mutant that must break behavior the selected tests check, such as a returned value replaced with `None` in a function they call, and confirm a test kills it. Run the original too: the same tests must pass. A canary that survives means mutants are not reaching the code (an installed copy shadowing `mutants/`, import-time capture, a process that does not inherit the active mutant, or code run as `__main__`), and every survivor from that context would be an artifact. Fix or exclude that context before the campaign, and report the canary identities and outcomes.

A low worker count is a starting point, not a requirement. Record worker count, timeout settings, process isolation and any coverage/stack-depth filters. Also record native thread-pool settings when relevant (e.g. `RAYON_NUM_THREADS`, `OMP_NUM_THREADS`, BLAS limits): several mutant workers can each launch a full native pool. Consider limiting native parallelism in the temporary environment, keeping baseline and verification settings consistent. Function-level selection and coverage filtering can improve cost, but can also hide untested code or produce survivors that a broader suite kills.

For native extensions or thread pools, first run a small representative mutation batch under a short explicit budget. Choose identities using the installed version's CLI; include a path that invokes native code, not only Python validation. If it hangs or repeatedly times out, investigate process isolation before spending the main campaign budget. Use the default execution mode when it works; supported alternatives such as `process_isolation = "forkserver"` are diagnostics, not an unconditional default or proof that results are correct. Preserve diagnostic results separately and use a fresh campaign when changing isolation.

After generation, check mutant identities against intended exclusions, including unused functions, pragmas and pattern filters. Do not assume syntax accepted by another mutmut release worked. If an exclusion failed, correct it before continuing or explicitly remove those identities from behavioral interpretation and disclose their counts.

Also tabulate mutant counts per source file. A file in scope with no mutants, or far fewer than its size suggests, was not assessed: mutmut skips some constructs (for example functions defined under a module-level `if`, such as platform guards), and `only_mutate`/`do_not_mutate` patterns can match more than intended. Report such files as unassessed rather than clean. `scripts/survivors.py` (below) writes this table, listing modules that got no mutants, and can run as soon as mutants are generated.

When the scope is a set of functions, also count mutants per in-scope function. Mutmut 3.x skips every decorated function except those with a single `@staticmethod` or `@classmethod`; no setting changes this. `@contextmanager`, `@cache`, `@property` and framework-decorated functions therefore get no mutants, and per-file counts hide it. Report them as unassessed, and cover the ones that matter with manual mutants.

**Manual mutants.** Mutmut operators do not change lock scope, resource closing, work moved into or out of a critical section, call order, or an early return ahead of expensive work. When such a property is in scope, or the code is skipped, write the change by hand: copy the scratch source to a fresh directory per mutant, apply one exact string replacement (assert it matches once), run the selected tests and record the outcome. Include the unmutated copy as a control. Classify properties that a deterministic single-threaded test cannot observe (for example removing a lock) as such, not as test gaps.

Use [scripts/bounded_run.py](scripts/bounded_run.py) for a bounded command on POSIX systems. Resolve the script path relative to this skill, then invoke it from the scratch root with the campaign interpreter:

```sh
<venv>/bin/python <skill-dir>/scripts/bounded_run.py \
  --seconds 120 --grace-seconds 5 \
  --log <artifact-dir>/campaign.log --summary <artifact-dir>/campaign-run.json \
  -- <venv>/bin/mutmut run --max-children 4
```

Launch a campaign longer than a few minutes as a background task where the harness supports one, and poll its log, so that a user message, an interrupted tool call or a tool timeout does not kill it. An interrupted `mutmut run` resumes from its cached results when rerun with unchanged configuration, tests and dependencies; a resume counts against the cumulative campaign budget, and is not a reason to extend it.

The helper logs combined output and elapsed time, sends SIGINT to the command's process group at the deadline, then escalates to SIGTERM and SIGKILL if needed. Set the enclosing tool timeout longer than the deadline plus both grace periods and cleanup margin, so the helper can finish. On expiry it returns 124 even if the child exits cleanly while handling SIGINT; this is an interrupted run, not a completed campaign. After it returns, save `mutmut results --all true` (plain `results` omits killed mutants) and identify unchecked mutants separately: the helper does not infer mutation counts. It also handles an external SIGINT/SIGTERM, but cannot recover from its own SIGKILL or workers that detach from its process group.

Stop at the stated budget, on persistent infrastructure failures, or when enough verified evidence answers the question. Preserve completed results and identify unexecuted work; do not silently extend the campaign or retry indefinitely. Cached results are not fresh verification after test/dependency/configuration changes; check invalidation behavior or use a fresh scratch campaign.

If automated mutation testing is blocked, disclose that before substituting a materially narrower manual sample. State which behavior remains unassessed; do not present the fallback as equivalent coverage.

## Get the cheap signal first

Running every mutant against every test it touches is the slowest way to find most gaps. Each survivor costs every test mapped to its function, and for integration-style suites that is nearly the whole suite. Unless the user asks for an exhaustive run, work through these steps and stop when the question is answered.

1. **Run branch coverage once**, in the scratch environment, before any mutation (e.g. `pytest --cov=<package> --cov-branch --cov-report=term-missing`, with pytest-cov installed there only). Code that no test reaches, whether a branch, a whole function, or another platform's code, is the cheapest gap to find: one suite run instead of a mutant run per line. Record those lines as candidate gaps, subject to the usual supported-status check.
2. **Then skip mutating uncovered lines** with `mutate_only_covered_lines = true`. Coverage is recorded only in the test process, so code that runs only in a subprocess or worker gets no mutants at all and no warning. Use this option only together with the per-file mutant counts and the canary check, and report any module that drops to zero mutants as unassessed.
3. **Bound hangs before the campaign.** A mutant that deadlocks runs until mutmut's limit of about `(estimated seconds of its tests + timeout_constant) × timeout_multiplier`, which is 15× by default. A few hangs can take a large share of the run. Set `timeout_multiplier` to about 3, and add a per-test timeout (pytest-timeout in the scratch environment, with `--timeout=<a few × the slowest test>` in `pytest_add_cli_args`). Do not go much lower: the estimates come from the stats pass, and survivors on a loaded machine can run 1.5× their estimate. Collect stats on a quiet machine, since load during the stats pass inflates every later limit.
4. **Sample a few mutants per function, then drill down.** After mutants and stats exist (`mutmut run '__none__*'` generates both, then stops because no mutant matches), run 3–5 mutants of every function in one short time-boxed run: [scripts/sample_mutants.py](scripts/sample_mutants.py) `--per-function N` prints the names. Survivors cluster in a minority of functions, so a sample flags most of the functions worth reading for a fraction of the cost. Then run every remaining mutant of the flagged functions (`--drill-down`). Sampling misses isolated survivors in functions where the sample happened to be killed; report the sample size and policy. A function whose sampled mutants were all killed gets no further mutants. A module with many unchecked mutants and no survivors was sampled, not shown clean. Report its executed fraction and which functions were sampled.
5. **Leave the slowest tests out of the first pass** when a few tests dominate suite time, by selecting the rest in `pytest_add_cli_args_test_selection`. Confirm every survivor you report against the full suite (see verification below). Decide the test selection before the campaign: changing it resets every cached result, so export results first.

Pass all chosen names to one `mutmut run`: each run repeats the clean-test and forced-fail passes. Mutmut-specific pitfalls that cost time are listed in [references/mutmut-3x.md](references/mutmut-3x.md).

## Triage survivors against supported behavior

Triage can start before the campaign ends: mutmut finishes some files before others, and their survivors are final. Reviewing them while the rest runs uses the waiting time; keep the campaign's budget separate from triage time.

Run the survivor dump after the campaign, or on finished files during it; it also refreshes the per-file status table. When survivors number more than a few dozen, use its buckets to choose a sample. From the scratch project root, with the campaign's interpreter:

```sh
<venv>/bin/python <skill-dir>/scripts/survivors.py --out <artifact-dir>
```

Resolve `<skill-dir>` to this skill's directory, not a harness-specific home path. The script writes every survivor diff to `survivor_diffs.txt`, a per-module listing by mechanism to `survivor_buckets.txt`, counts by file and status (including "no tests" and unchecked) to `status_counts.txt`, the "no tests" identities to `no_tests.txt`, and version/backend details to `survivor_dump.json`. Its fast path uses version-sensitive mutmut internals; it reports internal-API versus CLI-fallback counts and reasons. CLI fallback can take minutes rather than seconds. See the script's docstring for versions actually exercised; a listed version is not a compatibility guarantee. Failed or empty diff retrieval stops the dump rather than silently classifying missing evidence.

Buckets (message text, dropped or `None` argument, serialization, logic/value) are a regex heuristic for choosing a sample, not verdicts: a "logic" survivor can be harmless and a "message" survivor can matter when wording is specified. If message-text survivors dominate and wording is not a contract, check whether the installed version's `do_not_mutate_patterns` can suppress them in a rerun, and disclose any such filter.

Review a disclosed sample drawn from every bucket, weighted toward logic/value survivors, or all survivors when few. Around twenty can be useful for an initial tool assessment; it is not a mandatory quota or a statistical prevalence estimate. Read exact mutant diffs, production callers and relevant assertions.

For the chosen cut and the strongest contract mismatch, look for a relevant mutant in `mutmut results --all true`, including kills. Inspect the diff and replay it to identify which assertions fail.

Save new leads from triage, such as a path used only by tests or a cluster of harmless survivors, for follow-up. Leave the frozen note and experiment scope unchanged.

If the original appears wrong, route that case to the correctness check below. Classify the remaining reviewed survivors:

| Class | Interpretation and next action |
| --- | --- |
| Actionable test gap | The original meets the requirement, the mutant violates it and existing assertions miss the regression. Name the behavior, impact and a discriminating check. |
| Equivalent or harmless | Defaults, redundant validation (including checks repeated in another layer, such as a native core raising the same error type and message), irrelevant wording, or unreachable changes leave the supported contract intact. Explain the evidence; do not claim universal equivalence from a few passing cases. |
| Numerical/tolerance tradeoff | Difference is rounding, algebraic cancellation or a small approximation change. Judge against the actual numerical contract, not an urge to kill the mutant. Exact endpoint semantics can still matter when specified. |
| Tool/execution artifact | Mutation was not exercised as intended, relevant tests were omitted, or import/process state masks it. Diagnose before calling it a gap. |
| Unresolved | Evidence is insufficient, or the code's supported status is unclear. State the next check rather than forcing a verdict. |

Triage "no tests" mutants as well; they are never run, so they are not survivors, and they are often the plainest gaps. Group them by function and decide for each function which applies:

- **Unreached:** no selected test calls the function. If it is supported product code, that is a test gap for the whole function; one test that exercises its behavior usually covers many of its mutants. Check supported status as for any other finding.
- **Reached but not recorded:** tests do exercise it, but outside the process where mutmut records calls, such as a subprocess, a forked child, a worker pool, an `atexit` or fork hook, or code run as `__main__`. This is a tool artifact, not a gap. Report it as unassessed, or handle that context deliberately (see the canary check), and disclose the count.

Watch for these masking patterns:

- Tests that check only shape, finiteness, positivity or repeatability while missing requested parameter values, mathematical correctness or recorded metadata.
- An explicit test value that equals the default or auto-resolved value, so ignoring the parameter is invisible. Check what the auto value resolves to before trusting a pass-through assertion.
- A fixture whose name promises coverage it never reaches (e.g. "duplicate points" that never produce the zero-length case the guard handles). Confirm the guarded branch executes.
- A grep hit showing a value used in tests, on a path that fails, mocks or returns before the code under test runs. Confirm the path reaches it before calling a survivor suspicious or covered.
- Small inputs that never span a batch, chunk or page boundary, so accumulator and loop-bound mutants survive.
- Identity assertions on mocks: `Mock().method()` returns the same `return_value` on every call, so `assert first is second` passes without caching. Use `side_effect=lambda *a, **k: Mock()` when identity is the contract.
- A fixture that sets up the condition (a rotated page, a boundary value) while the assertions never check the behavior that depends on it.

For branch audits, note for each survivor whether its line changed in the diff, so branch-introduced gaps are separate from existing ones.

## Independently verify material findings

Derive expected results independently from a rule, calculation or invariant. Compare original and mutant in fresh processes with matching inputs, dependencies and verified imports. For a test gap, the proposed assertion passes the original and rejects the regression. If the original fails the independent check, investigate before recommending any assertion that would preserve its result.

Prefer this cost-aware sequence: inspect the exact diff and supported contract; run a small discriminating original/mutant public-API probe; rerun the relevant existing tests with the mutant active before import; then spend full-suite time only on decision-driving candidates. A failing probe demonstrates the changed behavior, not that existing tests miss it. A fresh relevant-test failure may reveal an execution artifact instead of a test gap. Record the verification level separately for every finding.

Activate one mutant in a fresh process as described in [references/mutmut-3x.md](references/mutmut-3x.md), and run the original from the copy with the unmutated source path. Have each probe print the imported package path, so that a probe that silently loads the wrong copy is visible.

**Import-time state can produce false survivors.** Registries, decorators, constants derived from functions, and module-level cached objects may be constructed before a mutant becomes active. Activate the mutant before import in a fresh process and rerun the existing relevant test. If it catches a confirmed regression, avoid adding a redundant assertion. Changing forkserver warmup alone does not establish a fix. Verify mutation propagation for subprocess tests as well.

Distinguish a gap in the selected tests from a gap in the repository suite. To run the full suite against a mutant, first give `mutants/` everything the other tests read (see the reference), and rerun the full-suite baseline there before trusting any mutant result.

Budget full-suite checks separately within the overall audit reserve. Measure the full-suite baseline before choosing concurrency: native-heavy parallel runs can be slower through contention even when selected tests are cheap. Prefer sequential or low-concurrency verification unless measurements justify more. Choose a few decision-driving mutants, bound their runs and record concurrency and wall time. Before a batch, tell the user the estimate (mutants × baseline time), run it in the background, and write each mutant's verdict as it finishes so an interruption keeps completed results. An interrupted full-suite run has no pass/kill verdict, even if all completed tests passed. Otherwise disclose the test-selection limit. Timeouts, worker crashes and collection/import failures are not proven assertion kills. Keep compile/type-invalid mutations separate where the tool exposes them; do not invent an unviable count when it does not.

### Does a test protect a defect?

Within the verification budget, investigate the most consequential mismatch. Check that the rule and test concern the same input, units, processing stage and user path. Check the assertion's history for decisions that supersede the docs. If intent remains unclear, report a **contract conflict** with both interpretations and what would settle it.

Try a relevant mutant or a minimal manual correction in a scratch copy. Replay the tests, check neighboring inputs and trace each failure. A threshold change might fix shipping for members and break it for guests. Narrow the correction until it preserves valid behavior.

| Evidence for **Test protects a defect** | Original | Candidate correction |
| --- | --- | --- |
| Independent probe of the disputed case | Fails | Passes |
| Existing assertion on that case | Passes | Fails on the disputed result |
| Corrected assertion in a scratch copy | Fails | Passes |

Recommend changing code and assertion together only when the rule is clear and all three checks hold. Preserve unrelated assertions. A crash, timeout or unrelated failure cannot establish this finding. If the defect is confirmed but no reviewed assertion requires the wrong result, report the defect and any verified coverage gap.

## Simplify or retire?

Try only the chosen cut within the existing verification budget. If the original already fails the promise the cut must preserve, investigate that mismatch first. Report the cut separately from mutmut statuses, counts and survivor classes.

For each test that appears to defend the behavior, ask **how could a user encounter the situation this test creates today?** A fixture can recreate a configuration the product stopped supporting. Check the premise before treating a failure as a reason to keep the feature.

Use the manual mutant procedure. In one scratch copy, make the smallest useful cut. In another, inject the bug in behavior that must remain. Run the same focused tests and an independent probe through the public interface on both copies and the original. Confirm the probe passes on the original and catches the bug. Inspect each failure before drawing conclusions.

When claiming runtime savings, compare the work done on the same inputs through the first use of the result. Check whether the cut merely shifts work to the next step.

| Effect of the cut | A test fails | Tests pass |
| --- | --- | --- |
| A current promise breaks | Identify the protection to keep unless the user retires the promise. | Verify the gap against the current promise. |
| The probe still sees the promised outcome | Check for a missed requirement. If only an incidental detail is pinned, propose simplifying the code and its assertions together. | Propose the cut if it saves meaningful work. State what the probe covered. |

If a test protects several things, identify the individual assertions to keep or replace. Before recommending a change to them, replay the bug against the simplified copy with the proposed assertions. If it slips through, preserve the protection until a replacement catches it. For example, a timeout helper can log a signal without sending it. A child that exits on that signal tests delivery directly.

Even for a documented feature with active users, weigh ongoing maintenance against what those users would lose, their best alternative and the cost of migrating. Rare use can still justify keeping a recovery path. Missing callers or passing tests alone cannot justify removal. When support is unclear, preserve the behavior and ask what should be supported before recommending new tests. Retiring a promise requires a user decision.

## Report and recommend

Report:

- Revision/working-tree provenance, tool/runtime versions, exact commands/configuration, source and test scope, scratch-copy changes (layout renames, uninstalled package, deselected tests), and artifact paths.
- Dead-code/supported-status screening: vulture command, which candidates were confirmed or dismissed, and what was excluded or labeled unresolved.
- Baseline results and host load, canary mutants and their outcomes, campaign wall time, setup/build cost and full-suite verification cost where measured, and generated/executed/killed/survived/timeout/no-test/other counts as exposed by the tool, per source file. Give each file's executed fraction. Do not call a file clean when most of its mutants are unchecked. Name files that were in scope but unassessed (no mutants, unchecked, or "no tests" as an artifact). Separate interrupted, resumed or targeted diagnostic runs from the main campaign.
- "No tests" functions, classified as unreached or reached but not recorded.
- Coverage-pass findings (code no test reaches) separately from mutation findings, and the sampling, test-selection and timeout settings used for each mutation run.
- Survivor bucket counts, then the reviewed sample: identity and source location, class, reason, reproduction status and worthwhile next action. Separate source-inspected candidates from experimentally verified findings, and selected-suite from full-suite verification.
- **Correctness.** Limit conclusions to the cases checked. Disclose unassessed cases and missing independent evidence. For each mismatch, give the rule and source, input, expected and actual results, affected assertion, verification level and impact on callers or stored data. Separate confirmed defects from unresolved conflicts. Keep mutation counts unchanged.
- **Simplify or retire?** Recommend keeping, simplifying or retiring the behavior, or name the missing evidence. Explain which evidence mattered and any correction to the frozen note. Give the proposed cut, cost, affected users or data, test and probe results, and assertions to keep or replace. Distinguish measured savings from estimates. If skipped, say why briefly.
- Friction and limitations: imports/layout, native validation or extension builds, metadata/subprocess exclusions, flaky/slow tests, execution artifacts, sampling, unexecuted mutants and tests not run.
- Recommendation tied to the evidence: skip, one-off audit, occasional targeted manual use, or automation. Cheap runtime alone does not justify a score gate; include triage cost, false-survivor risk and signal quality. Do not generalize a bounded selected-suite score to repository-wide quality.

For useful gaps, propose focused improvements to existing tests where practical. Prefer a few behavioral assertions that catch multiple plausible bugs over a test per mutant, exact error wording, embedding goldens or exhaustive unsupported-input rejection. Create implementation follow-ups only when requested or part of the user's workflow; include the supported contract and reproducer evidence. Assessment completion does not assert those fixes shipped.
