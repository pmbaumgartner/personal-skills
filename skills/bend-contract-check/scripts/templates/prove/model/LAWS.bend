import Base
import ./Model.bend as M

# Laws about the model, one per rule in the claim in ../CONTRACT.md.
# Shape (from the checked transit example):
#
# law cancellation_precedes_stop_status:
#   for skipped: Bool
#   {M.classify(True{}, skipped) == M.Cancelled{} : M.Status}
#
# Quantify over whole previous states where you can ("for rows: List<&2, M.Row>"),
# and add a hypothesis argument for conditional rules ("for fresh: {... == True{} : Bool}").
