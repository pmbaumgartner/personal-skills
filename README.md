# Personal skills

Custom agent skills, with local activation managed by symlinks.
This repository continues the history of `kata-workflow`.

## Skills

- `agentsview-quickref` is a pocket reference for searching AgentsView sessions and reading
  the messages around a match.
- `architecture-ratchet` maps dependencies, turns boundaries into automated checks,
  and reduces existing exceptions one refactor at a time.
- `bend-contract-check`: sketch a check of one behavior in existing code against a small Bend
  model; the code and the model run on the same events, and each difference becomes a short replay.
- `complexity-diff-review`: how a commit, pull request or branch changed per-function complexity.
- `context-file-audit`: review `CLAUDE.md`, `AGENTS.md` and similar files and propose a leaner version.
- `distill`: turn a long session, a large codebase or several long documents into the smallest
  explanation, plan or handoff a reader can act on. It replaces `grug-consult`, `mdl-focus` and
  `what-if-it-were-easy`, now in `archive/`.
- `evidence-based-design-review`: structural simplifications backed by SCC history and graph evidence.
- `frontend-design-plus`: design or review web UI with a subject-grounded direction, and audit it
  for generated-UI smells.
- `fresh-eyes`: the one or two things a project isn't thinking about that would make it much
  easier to build or much better to use.
- `kata-workflow`: issue management with Kata, as epics of agent work between decision and review gates.
- `mine-lint-candidates`: find review findings that recur across agent sessions and turn the
  mechanical ones into lint rules.
- `mutmut-audit` uses bounded Python mutation runs to find test gaps, tests that protect
  defects, and behavior worth simplifying or retiring.
- `plain-language` helps agents answer the user's question first and keep the details
  the user needs to decide or act.
- `pragmatic-gamedev-review`: review game and engine code for overengineering, runtime cost,
  iteration speed and debuggability.
- `rex-delegate`: hand a self-contained task to another agent in a background Rex tab, then
  collect its result.
- `rex-tui-test` exercises keyboard input, focus and live resizing in a disposable Rex session.
  Its Lua helper waits for visible text and captures named frames. The optional
  `rex-shot` command saves a PNG or animated GIF.
- `term-alignment` finds unclear or competing names, looks up terms for the patterns and
  concepts your project uses, and applies the choices you make in a worksheet.
- `test-audit-lite`: quickly find tests that cost more than they protect.
- `test-rederivation`: re-derive what the tests should be without seeing them, then compare.
- `tncqr2`: thermo-nuclear code-quality review with evidence checks and findings picked by ID.
- `vestigial-code-audit` finds leftover code, redundant work and abstractions worth removing,
  and checks what behavior each cut would affect.

The rest are synced from upstream (see [External skills](#external-skills)).

## Local setup

Clone this repository wherever you keep projects, then:

```sh
mkdir -p ~/.local/bin ~/.agents/skills
ln -s "$PWD/bin/skills" ~/.local/bin/skills
skills list
skills enable distill
```

Run the setup commands from the repository root. Do not overwrite an existing
`skills` command or skill directory: inspect and reconcile it first.
The script finds its checkout through its own symlink, so the checkout need not
live at any particular path. uv and Git are required; uv manages Python for the script.

Claude Code shares the active collection through
`~/.claude/skills -> ~/.agents/skills`. On a new machine, create that link only
if `~/.claude/skills` does not already exist. Other agents need to be configured
to discover the shared collection; their separate skill directories are not
changed by this tool.

### Rex terminal tests and optional screenshots

Follow [rex-tui-test](skills/rex-tui-test/SKILL.md) to run `rex-drive.lua` with
the local `rex do`. No plugin installation is needed. With Node.js 22+ and
npm, `npm run test:live --prefix skills/rex-tui-test/scripts` exercises the
driver in a temporary Rex session.

For screenshots, run these commands from the repository root to install and
test the optional renderer.

```sh
npm ci --prefix skills/rex-tui-test/scripts
npm test --prefix skills/rex-tui-test/scripts
ln -s "$PWD/skills/rex-tui-test/scripts/rex-shot" ~/.local/bin/rex-shot
rex-shot --help
```

## Commands

```sh
skills list
skills enable thermo-nuclear-code-quality-review
skills disable thermo-nuclear-code-quality-review
skills invocation thermo-nuclear-code-quality-review
skills invocation thermo-nuclear-code-quality-review manual
skills pin plain-language
skills unpin plain-language
skills update
```

Enable creates an absolute link in `~/.agents/skills`. Disable removes only a
link belonging to this checkout, never the skill source. Existing directories
and foreign links are protected. Activation is machine-local, not tracked.
Restart your agent session if its skill list does not refresh.

All source skills have a normal `SKILL.md`, even when disabled.
Invocation is a separate, tracked setting of each skill: `auto` lets agents
choose the skill on their own, while `manual` runs it only when explicitly
invoked. Enabling a skill does not change its invocation setting.
`skills invocation <name>` shows the setting and reports when agents disagree;
`skills invocation <name> manual|auto` sets it for every agent at once, through
`disable-model-invocation` in `SKILL.md` (Claude Code and Pi) and
`policy.allow_implicit_invocation` in `agents/openai.yaml` (Codex).

Pinning tells agents to load a skill at the start of every conversation. It suits
short skills that hold standing instructions, such as `plain-language`.
`skills pin <name>` enables the skill and adds its name to a marked block in
`~/.agents/AGENTS.md`:

```markdown
<!-- skills:pinned:start (written by "skills pin"; edits inside are replaced) -->
## Pinned skills

Before your first reply in each conversation, load these skills and follow them throughout: `plain-language`.
Do not mention loading or using these skills unless the user asks.
<!-- skills:pinned:end -->
```

Run `skills pin <name>` again for any pinned skill to refresh the instructions
for all pins without changing their order.

The command changes only the text between the markers, so the rest of the file is
yours, and you can move the block. `skills unpin <name>` removes the name, and
removes the block when no names are left. `skills disable` unpins the skill too.
A pinned skill needs `auto` invocation, because the agent loads it on its own.
`skills list` marks pinned skills and flags a pin that agents cannot load.

Pinning works only if your agents read `~/.agents/AGENTS.md`. One way is to link
`~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md` to it. Each pinned skill adds a
load step to every conversation, so pin only what should apply to every reply.

Invoke an enabled skill explicitly, whatever its invocation setting:

- Claude Code: `/distill`
- Pi: `/skill:distill`
- Codex: `$distill`

## Editing and updating

Edit files under `skills/`, try them in your agent, then commit and push.
Edits are live immediately for enabled skills. `skills update` runs
`git pull --ff-only` and refuses to run with uncommitted changes.

The initial local migration deliberately does not reuse the old
`kata-workflow` GitHub remote. After creating your new remote, configure it:

```sh
git remote add origin <your-personal-skills-repository-url>
git push -u origin HEAD
```

The old GitHub repository is not renamed or modified by this setup.

## External skills

Sync the upstream collections explicitly from the repository root:

```sh
bin/sync-external-skills
bin/sync-external-skills --check  # no writes; exit 1 when updates are available
```

The script requires uv and Git. It fetches `main` from:

- [Cursor team kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit/skills/thermo-nuclear-code-quality-review):
  copies `thermo-nuclear-code-quality-review` without changing its prompt or frontmatter,
  and copies its `SKILL.md` and license into `tncqr2/references/`, which `tncqr2` links to.
- [Roborev analysis prompts](https://github.com/kenn-io/roborev/tree/main/internal/prompt/analyze):
  wraps each `.txt` prompt in a `roborev-analyze-<type>/SKILL.md`, converting
  underscores to hyphens (for example, `roborev-analyze-api-design`). The wrapper
  adds a description, scope guidance, and source link; the prompt is preserved.
- [Anthropic skills](https://github.com/anthropics/skills/tree/main/skills/skill-creator):
  copies `skill-creator` and its supporting files, renaming the skill and its
  `SKILL.md` frontmatter `name` to `skill-creator-claude`.
- [OpenAI Codex](https://github.com/openai/codex/tree/main/codex-rs/skills/src/assets/samples/skill-creator):
  copies `skill-creator` and its supporting files, renaming the skill and its
  `SKILL.md` frontmatter `name` to `skill-creator-codex`.
- [HumanLayer skills](https://github.com/humanlayer/skills/tree/main/plugins/show-me/skills/show-me):
  copies `show-me` and its supporting files, adding the repository license.
- [i-have-adhd](https://github.com/ayghri/i-have-adhd/tree/main/skills/i-have-adhd):
  copies `i-have-adhd` and its supporting files, adding the repository license, and
  switches its invocation from `manual` to `auto` so agents can use it on their own.

Upstream licenses are included with each skill. `external-skills.lock.json`
records source commits and generated-file hashes. Review and commit the resulting
changes; `skills update` still only pulls this repository and does not sync upstreams.

Sync refuses to overwrite local edits or conflicting files. Review those changes
before using `--force`, which replaces them with upstream content, or deletes them
if upstream no longer generates them. Removed upstream prompts have their unchanged
generated files removed; unrelated files are left alone. Upstream-provided
`agents/openai.yaml` files are managed too, so changes to them, like changes to
managed `SKILL.md` invocation flags, count as local edits.

Sync does not enable skills or change active skill links. Use `skills enable <name>`
after syncing. Skills installed outside this checkout are untouched.

## Lint rules

`lints/` holds shared ast-grep rules for problems that code reviews keep finding. So far they cover API design, untyped data, dense expressions and test value, but those families aren't exhaustive.

Run `<path-to>/lints/scan.py src/ tests/` from another repository for a
[report grouped by rule](lints/README.md#running) with a suggested fix and
all matching line ranges.

To run them when Codex or Claude Code finishes a turn, install `ast-grep` and run
these commands from this checkout. The default is both agents.

```sh
bin/lint-hooks enable
bin/lint-hooks status
bin/lint-hooks disable
```

Use `--agent codex` or `--agent claude` to change just one. **Review the new
Stop hook in Codex with `/hooks`** before first use. See the
[lint guide](lints/README.md#codex-and-claude-code-hooks) for scope, setup
and manual scans.

## Verification

```sh
uv run --python '>=3.14' -m unittest discover -s tests -v
ast-grep test -c lints/sgconfig.yml --skip-snapshot-tests
```
