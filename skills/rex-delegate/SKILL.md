---
name: rex-delegate
description: Delegate a self-contained coding task to another agent (Claude Code, Codex, or Pi) running non-interactively in a background Rex tab, usually in its own git worktree, then collect its result. Use when asked to delegate, hand off, or get a second agent's attempt or opinion.
disable-model-invocation: true
---

# Rex Delegate

Run another coding agent on a task without leaving this session. Each run gets a
background Rex tab named "↳ agent: task", placed just after the caller's tab
with its other delegates, which shows the run as working, done, or failed. It gets its own git worktree by default, and a short
result you read when it finishes.

Requires a Rex terminal (`REX_BLOCK` set), `git`, `jq`, and the agent on `PATH`.
The script is `scripts/rex-delegate` in this skill's directory.

## Run

1. Write the task to a prompt file. The delegate starts with none of your
   context, so state the goal, the relevant files, constraints, and what "done"
   looks like. The script appends instructions to work non-interactively, leave
   changes uncommitted, and keep the final message short.
2. Choose the model and effort. AGENT is `claude`, `codex`, or `pi`; use the
   one the user names. Unless the user already said which model or effort to
   use, look up what each agent would use:

   ```sh
   scripts/rex-delegate defaults [--cwd DIR] [AGENT...]
   ```

   It prints each agent's default model and effort from its settings files, or
   `unset` when the agent picks its own. Tell the user and ask whether to keep
   those or pass others. Effort levels are `low`, `medium`, `high`, `xhigh`,
   and `max` for claude; `off`, `minimal`, `low`, `medium`, `high`, `xhigh`,
   and `max` for pi; and whatever the model supports for codex, such as `low`,
   `medium`, `high`, and `xhigh`.
3. Start it.

   ```sh
   run_dir=$(scripts/rex-delegate run [--cwd DIR] [--here] [--close] [--title TEXT] \
     [--model MODEL] [--effort LEVEL] AGENT PROMPT_FILE)
   ```

   Pass `-` as PROMPT_FILE to read the prompt from standard input.

   `--model` and `--effort` go to the agent as its own flags; without them it
   uses its defaults. Pi takes `provider/model` or a model pattern.

   `--title` names the tab, as in "codex: TITLE"; without it, the prompt's first
   line is used. Give a few words that tell runs apart. `--close` closes the tab
   when the agent succeeds; a failed or interrupted run stays open to inspect.
   Use it when the user asks for tabs to close or you start many runs. The command prints the
   run directory and returns immediately. Start several runs to have agents
   work in parallel.
4. Collect the result:

   ```sh
   scripts/rex-delegate wait [--for 10m] "$run_dir"
   ```

   It prints the agent, its exit status, the model and effort, the working
   directory, the changed files and any commits (worktree runs only), and the
   agent's final message. It exits 0 once it has a result, whatever the
   agent's status; read that from the `exit:` line. Exit 124 means it is still
   running; call `wait` again. Any other exit means `wait` itself failed, and
   it prints why. Interrupted runs stop the agent and everything it started,
   and report the signal as their status: 130 for Ctrl-C, 129 when the tab was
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
checkout are not included; commit them first or describe them in the prompt.

Pass `--here` for read-only tasks, such as reviews or questions, or outside a git
repository. The delegate then runs in the directory itself.

Review a delegate's work with `git -C "$run_dir/worktree" diff` (and `status`
for new files). Bring changes over by applying that diff or by committing in the
worktree and cherry-picking. Report what the delegate did; do not merge its work
without the user's go-ahead.

## Permissions

Delegates cannot ask anyone for approval:

- **claude**: `--permission-mode auto`; anything that would prompt is denied.
- **codex**: `workspace-write` sandbox, so it writes only in its directory, the
  run directory, and temp directories, and has no network.
- **pi**: no permission system; it can run any command.

## Clean up

Each run keeps its state in `${XDG_STATE_HOME:-~/.local/state}/rex-delegate/<id>/`:
`prompt.md`, `result.md`, `report.md` if the delegate wrote one, `exit`, and
`worktree/` unless it ran with `--here`. When the user is done with a run:

```sh
rex block close "$(cat "$run_dir/block")"
# Worktree runs only; this discards the delegate's changes:
git -C "$run_dir/worktree" worktree remove --force .
git branch -D "delegate/$(basename "$run_dir")"   # in the original repository
rm -rf "$run_dir"
```

Ask before removing a worktree that has changes nobody has reviewed.
