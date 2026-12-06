# Example: a departure board checked beside its code

A complete, kernel-checked contract. It shows the layout the skill creates in a real repo:

- `app/` stands for the existing codebase (Python). `transit/board.py` is the code under
  test. It has no verification code and imports nothing from `contracts/`.
- `contracts/mbta_boarding/` holds everything for the check:
  - `CONTRACT.md`: the claim, its sources and what is not covered.
  - `contract.mjs`: wiring, cases, shrinking and row descriptions.
  - `harness.py`: drives the real `Board` over JSON lines (standard library only).
  - `faults.py`: five deliberate faults, each a subclass of `Board`.
  - `model/`: `Model.bend`, `LAWS.bend`, `PROOF.bend`, the compiled `model.mjs`, and
    `bridge.mjs` (transport into the model, called in-process).
  - `fixtures/` (frozen inputs) and `replays/` (reduced fault inputs).

Run from this folder. Needs Node 18+ (or Bun) and Python 3 for the harness; no Bend:

```sh
R=../../scripts/contractcheck.mjs
node $R check  --contract contracts/mbta_boarding
node $R faults --contract contracts/mbta_boarding --outdir /tmp/replays
node $R replay --contract contracts/mbta_boarding contracts/mbta_boarding/replays/sticky.json
node $R replay --contract contracts/mbta_boarding contracts/mbta_boarding/replays/sticky.json --variant correct
(cd app && python3 -m transit && python3 -m unittest discover -s tests)
```

With Bend 2.0.40 and the BendTT kernel installed (see `../../references/install.md`), recheck
the laws and the compiled file:

```sh
node $R verify-model --contract contracts/mbta_boarding
```

Changes from the original project: the files moved into this layout; the Python adapter
became `contract.mjs` plus `harness.py`; `model/reference.mjs` became `bridge.mjs` (the same
encoding, exported as a function instead of a stdin loop); the app's `__main__.py` and
`tests/test_board.py` read fixtures from `app/fixtures/` instead of importing
`transit.cases`; the model source and its compiled file were renamed to `Model.bend` and
`model.mjs`, with contents unchanged byte for byte (the compiled file embeds no source file
name); `LAWS.bend` and `PROOF.bend` changed only the file name they import.

Schedule and realtime data provided by MassDOT and the MBTA. See `app/fixtures/SOURCES.md`.
This is an offline engineering example, not a current service advisory.
