# Contract: {{title}}

Id: `{{contract_id}}`

## Claim

What a user or caller sees, and the rule that decides it, in a few sentences. Write the model
from this; take only input and output shapes from the code.

Sources: TODO (ticket, bug report or pull request; the production caller of the entry point)

Checked at commit: TODO

Implementation read before modeling: TODO yes/no

## Where it lives

- Code under test: `TODO` (the entry point that the harness or `code.make()` drives)
- Events: TODO (the raw input shape, as JSON)
- Rows: key `TODO`; what the caller observes and where the harness reads it: TODO

## Not covered

- Choices the bridge makes when it encodes events (`model/bridge.mjs`): TODO
- Out of scope: TODO

## Open questions

- None yet. (A question the claim does not settle, the reading you picked, and the replay that
  shows it.)

When this check is kept, add "Specification sources" (who decided each unclear rule) and
"Results" (copied from the command output).
