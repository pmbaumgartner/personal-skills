---
name: rex-delegate
description: Delegate a self-contained coding task to another agent (Claude Code, Codex, Pi, or Antigravity) running non-interactively in a background Rex tab, usually in its own git worktree, then collect its result. Use when asked to delegate, hand off, or get a second agent's attempt or opinion.
disable-model-invocation: true
---

# Rex Delegate

Run another coding agent on a task without leaving this session. Each run gets a
background Rex tab named "↳ agent: task", placed just after the caller's tab
with its other delegates, which shows the run as working, done, or failed. It
gets its own git worktree by default, and a short result you read when it
finishes.

Requires a Rex terminal (`REX_BLOCK` set), `git`, `jq`, and the agent on `PATH`.
Run the script by its absolute path in this skill's directory; the examples
write that as `$SKILL_DIR/scripts/rex-delegate`.

## Run

1. Write the task to a prompt file. The delegate starts with none of your
   context, so state the goal, the relevant files, constraints, and what "done"
   looks like. A worktree run does not see uncommitted changes; see
   [Worktrees](#worktrees). The script appends instructions to work
   non-interactively, leave changes uncommitted, and keep the final message
   short. To have the delegate use a skill, name it in the prompt. A delegate
   loads its own agent's skills, not yours, so check that the skill is
   installed where that agent looks for skills.
2. Choose the model and effort. AGENT is `claude`, `codex`, `pi`, or `agy`
   (Antigravity); use the one the user names, and the model and effort they
   name. When they named neither, look up what the agent would use:

   ```sh
   "$SKILL_DIR/scripts/rex-delegate" defaults [--cwd DIR] [AGENT...]
   ```

   It prints each agent's default model and effort from its settings files, or
   `unset` when the agent picks its own. It reads DIR's settings files as they
   are, including untracked ones such as `.claude/settings.local.json`; a
   worktree run sees only those committed at `HEAD`, and `run` prints what the
   delegate will use. Tell the user and ask whether to keep
   those or pass others: a default can be slower or costlier than the task
   needs. When they named only one of the two, leave the other at its default
   without asking, and say what that default is when you report the run
   started. Effort levels are `low`, `medium`, `high`, `xhigh`, and `max` for
   claude; `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max` for
   pi; and whatever the model supports for codex, such as `low`, `medium`,
   `high`, and `xhigh`. For agy, `agy models` lists the model IDs, and each
   names its effort, as in `gemini-4-neon-low`; to pass `--effort` (`low`,
   `medium`, `high`, `xhigh`, or `max`), give the model without its effort, as
   in `gemini-4-neon`, or no model. Its `defaults` model, such as `Gemini 4
   Neon (XHigh)`, includes the effort.
3. Start it.

   ```sh
   "$SKILL_DIR/scripts/rex-delegate" run [--cwd DIR] [--here] [--keep] \
     [--title TEXT] [--model MODEL] [--effort LEVEL] AGENT PROMPT_FILE
   ```

   It prints the run directory, then the model and effort the delegate will
   use, and returns immediately. If those differ from what the user agreed to,
   tell them. Shell variables may not
   last from one command to the next, so keep that path and pass it literally;
   `$run_dir` below stands for it. Pass `-` as PROMPT_FILE to pipe the prompt
   in, as from a heredoc; `run` reads until standard input closes. Start
   several runs to have agents work in parallel.

   `--model` and `--effort` go to the agent as its own flags; without them it
   uses its defaults. Pi takes `provider/model` or a model pattern.

   `--title` names the tab, as in "codex: TITLE"; without it, the prompt's first
   line is used. Give a few words that tell runs apart. The tab closes when the
   agent succeeds; a failed or interrupted run stays open to inspect. `--keep`
   keeps a successful run's tab open too; use it when the user wants to watch
   or read a run's transcript afterwards.
4. Collect the result:

   ```sh
   "$SKILL_DIR/scripts/rex-delegate" wait --for 5m "$run_dir"
   ```

   Keep `--for` shorter than your shell tool's timeout; without it, `wait`
   blocks until the run ends. Exit 124 means it is still running; call `wait`
   again. Once it has a result it exits 0, whatever the agent's status, and
   prints the agent, its status on the `exit:` line, the model and effort, the
   working directory, the changed files and any commits (worktree runs only),
   and the agent's final message. The model and effort are those passed, or
   else what the settings files in the delegate's directory name; the agent
   does not confirm them. Any other exit means `wait` itself failed, and it
   prints why. Interrupted runs stop the agent and the processes it started,
   though one that detached from it, such as a server, can outlive the run.
   They report the signal as their status: 130 for Ctrl-C, 129 when the tab was
   closed, 143 for SIGTERM.

## Keep delegate output out of your context

A delegate's transcript stays in its tab. Read only what `wait` prints:

- Delegates are told to keep their final message under 200 words and to put
  longer detail in `$run_dir/report.md`. `wait` lists that file when it exists.
- `wait` shows at most 60 lines of the result and 20 changed files, then
  names the file that holds the rest.
- Read `report.md` or the full `result.md` only for the part you need, with
  `grep` or a line range rather than the whole file.
- Do not `rex capture` a delegate's tab. It holds the full transcript.

## Worktrees

By default the delegate works in a new worktree at `$run_dir/worktree` on branch
`delegate/<id>`, created from `HEAD`. Uncommitted changes in the caller's
checkout, including untracked files, are not included. Describe them in the
prompt, or ask the user before committing them.

Pass `--here` to run in the directory itself, for reviews, questions, or work
outside a git repository. The delegate keeps its usual write access to that
checkout. The script tells it not to change files there unless the task asks
for changes, so say plainly in the prompt whether it should.

Review everything a delegate did, including new files and any commits it made,
against the commit it started from:

```sh
git -C "$run_dir/worktree" add -A
git -C "$run_dir/worktree" diff --cached --binary "$(cat "$run_dir/base")"
```

Plain `git diff` misses new files, staged changes, and commits. To bring the
work over, pipe that diff to `git apply` in the caller's checkout, or commit in
the worktree and cherry-pick `$(cat "$run_dir/base")..delegate/<id>`. Report
what the delegate did; do not merge its work without the user's go-ahead.

## Permissions

Delegates cannot ask anyone for approval:

- **claude**: `--permission-mode auto --permission-prompts none`; anything that
  would prompt is denied.
- **codex**: `workspace-write` sandbox, so it writes only in its directory, the
  run directory, and temp directories, and has no network, unless the user's
  Codex config says otherwise.
- **pi**: no permission system; it can run any command.
- **agy**: `--dangerously-skip-permissions`; it can run any command except those
  on agy's denylist or your deny rules.

## Clean up

Each run keeps its state in `${XDG_STATE_HOME:-~/.local/state}/rex-delegate/<id>/`:
`prompt.md`, `result.md`, `report.md` if the delegate wrote one, `exit`, and
`worktree/` unless it ran with `--here`. When the user is done with a run:

```sh
"$SKILL_DIR/scripts/rex-delegate" clean [--force] "$run_dir"
```

It closes the run's tab, removes its worktree and `delegate/<id>` branch, and
deletes the run directory. It refuses a path that is not a run directory, a
run that has not finished, and a worktree with changes, untracked files, or
commits on its branch unless you pass `--force`, which discards them. Files
git ignores, such as build output, are discarded either way. Ask the user
before discarding work nobody has reviewed or brought over.
