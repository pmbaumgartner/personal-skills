"""Deliberate faults for the {{title}} contract.

Each fault changes one decision of the real code in a way that a user would notice.
`contractcheck faults` must catch every one, and each reduced replay must pass on "correct".
A fault that is not caught shows a gap in the cases or in the observables.

Prefer a subclass that overrides one method of the real class, or a copy of one function
with one change. Name each fault after the user-visible error. Add each name to `variants`
in contract.mjs.
"""

FAULTS = {
    # "stale-wins": StaleWins,
}
