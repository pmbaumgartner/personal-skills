import Base

type Status is Data:
  Listed{}
  Cancelled{}
  Skipped{}

type Update is Data:
  Trip{trip: Nat, day: Nat, cancelled: Bool, skips: List<&2, Nat>}

type Frame is Data:
  Snapshot{stamp: Nat, rows: List<&2, Update>}

def newer(t: Nat, s: Nat) -> Bool:
  Nat.is_gt(t, s)

def stamp(frame: Frame) -> Nat:
  match frame:
    case Snapshot{t, rows}:
      t

def choose(use_incoming: Bool, old: Frame, incoming: Frame) -> Frame:
  match use_incoming:
    case True{}:
      incoming
    case False{}:
      old

def accept(+old: Frame, +incoming: Frame) -> Frame:
  choose(newer(stamp(incoming), stamp(old)), old, incoming)

def latest(history: List<&2, Frame>, current: Frame) -> Frame:
  match history:
    case Nil{}:
      current
    case Con{frame, rest}:
      latest(rest, accept(current, frame))

def includes(stops: List<&2, Nat>, +seq: Nat) -> Bool:
  match stops:
    case Nil{}:
      False{}
    case Con{head, tail}:
      Bool.or(Nat.is_eq(head, seq), includes(tail, seq))

def classify(cancelled: Bool, skipped: Bool) -> Status:
  match cancelled skipped:
    case True{} _:
      Cancelled{}
    case False{} True{}:
      Skipped{}
    case False{} False{}:
      Listed{}

def select_status(here: Bool, found: Status, other: Status) -> Status:
  match here:
    case True{}:
      found
    case False{}:
      other

def lookup(rows: List<&2, Update>, +trip: Nat, +day: Nat, +seq: Nat) -> Status:
  match rows:
    case Nil{}:
      Listed{}
    case Con{Trip{id, date, cancelled, stops}, rest}:
      matches = Bool.and(Nat.is_eq(id, trip), Nat.is_eq(date, day))
      select_status(matches, classify(cancelled, includes(stops, seq)), lookup(rest, trip, day, seq))

def read_frame(frame: Frame, trip: Nat, day: Nat, seq: Nat) -> Status:
  match frame:
    case Snapshot{t, rows}:
      lookup(rows, trip, day, seq)

def departure(history: List<&2, Frame>, trip: Nat, day: Nat, seq: Nat) -> Status:
  read_frame(latest(history, Snapshot{0n, []}), trip, day, seq)

def scheduled_epoch(anchor: Nat, hour: Nat, minute: Nat, second: Nat) -> Nat:
  Nat.add(anchor, Nat.add(Nat.mul(hour, 3600n), Nat.add(Nat.mul(minute, 60n), second)))
