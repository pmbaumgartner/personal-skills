# Prove and Keep

Optional steps after a Sketch, done only when the user wants them. `contractcheck` below is
shorthand, not an installed command: it stands for `node <skill>/scripts/contractcheck.mjs`, or
`node contracts/contractcheck.mjs` once Keep has copied the runner into the repo. Type the full
command each time; a shell alias does not last from one command to the next.

## Prove (optional)

For a rule that is subtle or that others will rely on. Needs the kernel (`contractcheck doctor --need prove`
says `can prove laws (verify-model): yes`).

```sh
contractcheck init --repo <repo> --name <snake_name> --prove    # adds model/LAWS.bend and model/PROOF.bend
```

Write one law per rule in the claim, and one proof per law. Prefer laws about whole
transitions over laws about helpers: "a strictly newer empty snapshot restores every row,
whatever the previous rows were" says more than "newer(t+1, t) is true". Read
`references/bend-modeling.md` sections 4 and 5.

```sh
contractcheck compile --contract contracts/<name>        # model.mjs from Model.bend
contractcheck verify-model --contract contracts/<name>   # kernel verdict; model.mjs must match a recompile
```

Then make one to three plausible model bugs and confirm that each one breaks a law:

```sh
contractcheck verify-model --contract contracts/<name> --mutant "Nat.is_gt(t, s)" "Nat.is_gt(s, t)"
```

`CAUGHT` is the good result. `MISSED` means no law covers that change: add one, or say that
the rule is checked by execution only. `INVALID` means the mutant does not type-check: write
a well-typed one. A law that resists proof may be false, which is a finding.

## Keep (optional)

When the sketch should stay as a regression check, run
`contractcheck init --repo <repo> --name <snake_name> --harness <harness> --keep` (on the
existing contract, or with a new one). It adds the harness's faults file (`faults.py` or
`faults.mjs`), `replays/` with `replays/open/`, and copies the runner to
`contracts/contractcheck.mjs` (or `<contracts-dir>/`), so CI needs neither this skill nor any
package. It touches no other files.

- **Faults:** add a few deliberate faults (in `faults.py`, `faults.mjs`, or the harness), each
  changing one decision a user would notice. `code.variants` lists them for `make()`; a harness
  reports them in its reply to `{"variants": true}`. Then
  `contractcheck faults --contract contracts/<name> --outdir contracts/<name>/replays`. Every
  fault must be `CAUGHT`, and each replay must pass on `correct`. `MISSED` means the cases or
  rows do not reach that decision: fix them, not the fault. Without `--outdir`, replays go to a
  temporary folder; with it, review the diff before you commit.
- **Replays:** promote a fixed replay from `replays/open/` to `replays/` with a descriptive
  name only if its current inputs and fixture still exercise the original fault (see
  `adapter-api.md` §7). Keep historical-only replays out of the regression loop below.
- **`CONTRACT.md`:** add "Specification sources" (who decided each unclear rule) and
  "Results" (copied from the output), and keep "Open questions" current.
- **CI:** run the copied runner:

```sh
node contracts/contractcheck.mjs check  --contract contracts/<name> --outdir failures
node contracts/contractcheck.mjs faults --contract contracts/<name> --outdir /tmp/fault-replays
for f in contracts/<name>/replays/*.json; do
  node contracts/contractcheck.mjs replay --contract contracts/<name> "$f" --variant correct || exit 1
done
```

Save `failures/` (written only on failure) as a CI artifact. If the contract has laws, also run
`verify-model` when a `.bend` file changes; cache `~/.bend/bendtt` between runs, or build the
kernel as in `references/install.md`.
