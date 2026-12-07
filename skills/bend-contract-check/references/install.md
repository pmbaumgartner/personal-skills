# Installing Bend and Lean, locally and without telemetry

Read this when `contractcheck doctor` reports that `bend` or the kernel is missing (only
`doctor --need prove` checks the kernel). The runner already finds a local install in
`~/.bend/bin` (or `$BEND_HOME/bin`).
Running an already compiled contract needs Node and the application's runtime, not Bend;
`check --mutant` is the exception because it compiles the control and the edits.

`contractcheck` below is shorthand, not an installed command: it stands for
`node <skill>/scripts/contractcheck.mjs`, or `node contracts/contractcheck.mjs` once Keep has
copied the runner into the repo. Type the full command each time; a shell alias does not last
from one command to the next.

Checked on 2026-12-06 against Bend 2.0.40 (its install script, `bend guide`, and the
JavaScript bundled in the `bend` binary), Lean 4.34.0, elan 4.5.0 (README and source) and
Bun's documentation. Recheck after an upgrade.

## Contents
1. What needs what
2. What upstream recommends
3. Network use and how to turn it off
4. Recommended install: Bend
5. Recommended install: the kernel (Lean, once)
6. Alternative: elan, if you use Lean anyway
7. Check

## 1. What needs what

| Task | Needs |
|---|---|
| Ordinary `check`, `replay`, `faults` | Node 18+ (and the application's runtime for a harness) |
| Compile a model or run `check --mutant` | Bend in addition to the check's runtime |
| Prove laws (`bend --verdict`, `contractcheck verify-model`) | Bend and a built BendTT kernel |
| Build the kernel | Lean v4.34.0, **once** |

`bend --verdict` looks for a kernel at `~/.bend/bendtt/<hash>/bendtt`, where the hash covers
the Lean version and Bend's `bendtt.lean`. If none is there, it builds one with
`~/.elan/toolchains/leanprover--lean4---v4.34.0/bin/lean`, or else with `lean` and `leanc`
from `PATH` (about 40 s). The kernel links only system libraries, so once it is built, Lean
can be deleted. You need Lean again only when a Bend upgrade changes `bendtt.lean` (then
`contractcheck doctor` reports that the kernel cannot run), or if `~/.bend/bendtt` is deleted.

## 2. What upstream recommends

- **Bend:** `curl -fsSL https://bend-lang.com/install.sh | sh`. The script pins one version
  and the sha256 of each platform's archive, downloads the archive from GitHub, checks it, and
  installs `bin/bend`, `bend2/` and `guide/` into `~/.bend` (`BEND_HOME` overrides). It uses
  no sudo, edits no shell file, and prints the `PATH` line to add. `bend update` reruns it.
- **elan** (Lean's version manager): `curl https://elan.lean-lang.org/elan-init.sh -sSf | sh`.
  By default it asks to edit your shell profile and installs the latest `stable` Lean as the
  default toolchain. Its `lean` and `lake` proxies download any toolchain that a project's
  `lean-toolchain` file names, without asking. Uninstall with `elan self uninstall`.
- **Bend's error message** for a missing kernel asks for the elan toolchain
  `leanprover/lean4:v4.34.0` or `$BENDTT` set to a built kernel.

## 3. Network use and how to turn it off

| Tool | Contacts | When | Off |
|---|---|---|---|
| bend | `GET bend-lang.com/check?v=&os=&arch=` (user agent `bend/<version>`) | once a day, on any command; state in `~/.bend/check.json` | `BEND_NO_TELEMETRY=1` |
| bend (Bun runtime) | crash report to `bun.report` | if the runtime crashes; on by default on macOS and Windows | `DO_NOT_TRACK=1` |
| bend | `hub.bend-lang.com` | `import 0x<hash>/…` or `import <name>@<version>/…`, `--publish` | import only local files (contract models do) |
| bend | `bend-lang.com/install.sh` | `bend update` (pipes curl into sh) | do not run it; see section 4 |
| bend | `bend-lang.com/bendai/…` | `bend login` | do not run it |
| elan | GitHub and `release.lean-lang.org` downloads, elan self-update check | toolchain install; `lean`/`lake` in a folder whose `lean-toolchain` names a missing version | not installed in the recommended route |
| elan | your GitHub token (`GH_TOKEN`, or `gh auth token`) | only for Lean forks outside `leanprover/lean4` | `ELAN_GITHUB_TOKEN_SOURCE=none` |
| Lean, the kernel | nothing | — | — |

elan has no telemetry: the code is commented out and `settings.toml` says `telemetry = false`.
With the two variables set and only local imports, `--check-only`, `-o` and `--verdict` make
no network requests.

## 4. Recommended install: Bend

```sh
D=$(mktemp -d)
curl -fsSL -o "$D/install.sh" https://bend-lang.com/install.sh
less "$D/install.sh"   # expect: one pinned version, a sha256 per platform, writes only ~/.bend
sh "$D/install.sh" && rm -rf "$D"
```

The runner needs nothing more: it finds `~/.bend/bin/bend`, and it sets
`BEND_NO_TELEMETRY=1` and `DO_NOT_TRACK=1` on every Bend call unless you set them yourself.

To run `bend` by hand (`bend guide`, `--check-only`), link it into a folder that is already on
`PATH`. The link keeps Bend's files in `~/.bend`:

```sh
mkdir -p ~/.local/bin && ln -sf ~/.bend/bin/bend ~/.local/bin/bend
```

Then turn off telemetry for those manual runs too:

```sh
export BEND_NO_TELEMETRY=1   # no daily update check to bend-lang.com
export DO_NOT_TRACK=1        # bend runs on Bun: no crash-report uploads to bun.report
```

Put these lines where every shell that runs `bend` sees them. Agents and CI usually run
commands with `bash -c`, which reads neither `~/.bashrc` nor `~/.zshenv`. Such a shell
inherits the environment of the program that started it. So for zsh users, `~/.zshenv`
covers an agent started from a terminal, after the agent restarts. Otherwise, use the
agent's or CI's own environment setting.

To upgrade, repeat these steps instead of running `bend update`, then run `contractcheck doctor`.

## 5. Recommended install: the kernel (Lean, once)

Download the official Lean release, build the kernel with it, and delete it. No elan, no
profile edits, no automatic downloads, and nothing kept but the 3 MB kernel. The `.zip` is
about 800 MB and unpacks to 2.7 GB; the `.tar.zst` is smaller but needs `zstd`.

```sh
V=4.34.0
A=darwin_aarch64      # macOS Intel: darwin; Linux: linux, linux_aarch64
F=lean-$V-$A.zip
D=$(mktemp -d)
curl -fsSL -o "$D/$F" "https://github.com/leanprover/lean4/releases/download/v$V/$F"
gh api "repos/leanprover/lean4/releases/tags/v$V" --jq ".assets[] | select(.name==\"$F\") | .digest"
shasum -a 256 "$D/$F"     # must equal the digest above, after "sha256:" (also on the release page)
unzip -q "$D/$F" -d "$D"
PATH="$D/lean-$V-$A/bin:$PATH" node <skill>/scripts/contractcheck.mjs doctor --need prove
rm -rf "$D"
```

`doctor` runs a real `bend --verdict`, which builds and caches the kernel. It should end with
`can prove laws (verify-model): yes`. Run `doctor` again after `rm`: it still says yes.

## 6. Alternative: elan, if you use Lean anyway

Keep the toolchain installed only if you use Lean for other work. Install without profile
edits and without a default toolchain, so nothing is downloaded that you did not name:

```sh
D=$(mktemp -d)
curl -fsSL -o "$D/elan-init.sh" https://elan.lean-lang.org/elan-init.sh
less "$D/elan-init.sh"
sh "$D/elan-init.sh" -y --no-modify-path --default-toolchain none && rm -rf "$D"
~/.elan/bin/elan toolchain install leanprover/lean4:v$V
```

Bend finds this toolchain at its fixed path; `~/.elan/bin` need not be on `PATH`. If it is,
the `lean` and `lake` proxies can still download toolchains that a project asks for.

## 7. Check

```sh
node <skill>/scripts/contractcheck.mjs doctor --need prove
```

Exit 0 and `can prove laws (verify-model): yes` mean every phase can run here.
