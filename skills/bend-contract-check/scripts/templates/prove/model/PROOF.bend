import Base
import ./Model.bend as M
import ./LAWS.bend as Laws

# One def per law, with the same name and parameters. Patterns from the checked example:
#
#   {==}                                  both sides compute to the same term
#   match t: case 0n: {==}  case 1n+p: Laws.name(p)     induction on a Nat
#   %Equal.sym(Bool, expr, False{}, hyp) : {goal with _ for expr}
#                                         rewrite with a hypothesis, then {==}
#
# Check with: node contractcheck.mjs verify-model --contract <contract folder>
