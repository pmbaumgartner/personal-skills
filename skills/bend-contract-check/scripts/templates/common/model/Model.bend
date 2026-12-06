import Base

# {{title}}: reference model.
#
# Write it from the claim in ../CONTRACT.md. Take input and output shapes from public
# signatures and exports only. Write down open questions before you read the decision logic,
# and note in CONTRACT.md whether you read the implementation before modeling: a model copied
# from the code repeats the code's mistakes.
#
# `node contractcheck.mjs compile --contract <contract folder>` compiles this file to model.mjs.
#
# Checked syntax to copy (accepted by Bend 2.0.40 and the BendTT kernel):
#   <skill>/examples/transit/contracts/mbta_boarding/model/Model.bend
# Types, termination, encoding and the JS boundary: <skill>/references/bend-modeling.md
#
# Names: Base already defines Event, Key, Text, Wait, Ready, Done, Fail, Some, None and more
# (`bend base --types` lists them), and `Kind` is a keyword. Pick other names.
#
# TODO:
# 1. `type ... is Data` for one event (or frame) and for any status values.
# 2. A def that folds the event history into the state that decides the answer.
# 3. One def per question the bridge asks, for example status(history, key...) -> Status.
