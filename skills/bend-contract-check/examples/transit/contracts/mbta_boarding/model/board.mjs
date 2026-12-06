function word_to_u32(w) {
  let x = 0;
  for (let i = 0; w.$ === "WCon"; i++) {
    x |= Number(w.head) << i;
    w = w.tail;
  }
  return x >>> 0;
}

function u32_to_word(x) {
  let w = {$: "WNil"};
  for (let i = 31; i >= 0; i--) {
    w = {$: "WCon", head: ((x >>> i) & 1) === 1, tail: w};
  }
  return w;
}

function cmp_new(a, b) {
  return {$: a < b ? "LT" : a === b ? "EQ" : "GT"};
}

function tup_new(a, b) {
  return {$: "Tuple", fst: a, snd: b};
}

function nat_divmod(a, b) {
  return tup_new(b && Math.trunc(a / b), b ? a % b : a);
}

function nat_chk(n) {
  if (n > 281474976710655) {
    throw "bend: a Nat past the largest immediate 2^48-1";
  }
  return n;
}

function nat_in(n) {
  if (!Number.isInteger(n) || n < 0 || n > 2 ** 53) {
    throw "bend: expected a Nat host number: an integer from 0 to 2^53";
  }
  return n;
}

function f32_show(x) {
  let s = "nan";
  for (let p = 1; x === x && p <= 9 && f32_round(s) !== x; p += 1) {
    s = String(Number(x.toExponential(p - 1)));
  }
  return (Object.is(x, -0) ? "-0" : s).replace("Infinity", "inf");
}

function f32_bits(x) {
  return new Uint32Array(new Float32Array([x]).buffer)[0];
}

function f32_from_bits(u) {
  return new Float32Array(new Uint32Array([u]).buffer)[0];
}

function f32_read(s) {
  const re = /^[\t\n\v\f\r ]*[+-]?((\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?|inf(inity)?|nan)$/i;
  return re.test(s) ? {$: "Some", value: f32_round(
    s.replace(/inf\w*/i, "Infinity"))} : {$: "None"};
}

const f32_round = function f32_round(s) {
  const d = Number(s);
  const a = Math.abs(d);
  const f = Math.fround(a);
  const g = 2 * a - Math.min(f, 2 ** 128);
  if (g === f || Math.fround(g) !== g || g === Infinity) {
    return Math.sign(d) * f;
  }
  let k = 0;
  while (a * 2 ** k % 1 !== 0) {
    k += 1;
  }
  const [, i, r, e] = /(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(s);
  const n = Number(e ?? 0) - r.length;
  const x = BigInt(i + r) * 2n ** BigInt(k) * 10n ** BigInt(Math.max(n, 0));
  const y = BigInt(a * 2 ** k) * 10n ** BigInt(Math.max(-n, 0));
  return Math.sign(d) * (x === y || x > y !== g > f ? f : g);
};

const char_new = function char_new(c) {
  return c < 55296 || c >= 57344 && c <= 1114111 ? String.fromCodePoint(c) : String.fromCharCode(56320, c >>> 22, c >>> 11 & 2047, c & 2047);
};

function char_len(s, at = 0) {
  return s[at] === "\uDC00" ? 4 : s.codePointAt(at) > 0xFFFF ? 2 : 1;
}

function char_code(s) {
  return s.length < 4 ? s.codePointAt(0)
    : (s.charCodeAt(1) << 22 | s.charCodeAt(2) << 11 | s.charCodeAt(3)) >>> 0;
}

function string_contains(s, p) {
  // A match starts at a Char, not inside a packed U32 code.
  for (let at = 0; at <= s.length; at += char_len(s, at)) {
    if (s.startsWith(p, at)) {
      return true;
    }
  }
  return false;
}

function str_out(s) {
  return s.replace(/\uDC00[^]{3}/gu, "\uFFFD");
}

function str_in(s) {
  return s.replace(/\p{Cs}/gu, "\uFFFD");
}

// Array
// =====

function array_new(d, v, lgs) {
  if (d > 31 - lgs) {
    throw "bend: an array past the deepest block class 31 (depth + log2 words per cell)";
  }
  return Array(2 ** d).fill(v);
}

function array_node(a, b) {
  if (a.length !== b.length) {
    throw "bend: runtime fail-stop";
  }
  return a.concat(b);
}

function array_rmw(a, i, f) {
  const old = a[i %= a.length];
  a[i] = f(old);
  return tup_new(a, old);
}

// Run
// ===

function run_tail(f, x) {
  return {$: "$JMP", f: f.j?.f === f ? f.j : f, x};
}

function run_clo(j) {
  const f = (x) => run_loop(j(x));
  f.j = j;
  j.f = f;
  return f;
}

function run_loop(r) {
  while (r !== null && typeof r === "object" && r.$ === "$JMP") {
    r = r.f(r.x);
  }
  return r;
}

function run_lib(f, n) {
  return (...a) => a.length < n ? run_lib((...b) => f(...a, ...b), n - a.length)
    : run_loop(f(...a));
}

// Effect
// ======

const $0eff = Object.create(null);
const io_file_append = new Set();

function io_eff(k, run) {
  if (arguments.length > 2) {
    throw new Error("bend: " + k + " takes no need: an effect that waits parks itself");
  }
  if (k in $0eff) {
    throw new Error("bend: two effects register " + k);
  }
  $0eff[k] = run;
}
// Program
// =======

function $newer(_t_0, _s_0) {
  return $Nat_is_gt(_t_0, _s_0);
}

function $stamp(_frame_0) {
  const _t_0 = _frame_0["stamp"];
  return _t_0;
}

function $choose(_use_incoming_0, _old_0, _incoming_0) {
  if (_use_incoming_0) {
    return _incoming_0;
  } else {
    return _old_0;
  }
}

function $accept(_old_0, _incoming_0) {
  return $choose($$newer($$stamp(_incoming_0), $$stamp(_old_0)), _old_0, _incoming_0);
}

function $latest($0, $1) {
  for (;;) {
    {
      const _history_0 = $0;
      const _current_0 = $1;
      if (_history_0.$ === "Nil") {
        return _current_0;
      } else {
        const _frame_0 = _history_0["head"];
        const _rest_0 = _history_0["tail"];
        $0 = _rest_0;
        $1 = $$accept(_current_0, _frame_0);
        continue;
      }
    }
  }
}

function $includes(_stops_0, _seq_0) {
  if (_stops_0.$ === "Nil") {
    return false;
  } else {
    const _head_0 = _stops_0["head"];
    const _tail_0 = _stops_0["tail"];
    const _x_0 = $$Nat_is_eq(_head_0, _seq_0);
    const _x_1 = $$includes(_tail_0, _seq_0);
    return (_x_0 || _x_1);
  }
}

function $classify(_cancelled_0, _skipped_0) {
  if (_cancelled_0) {
    return {$: "Cancelled"};
  } else {
    if (_skipped_0) {
      return {$: "Skipped"};
    } else {
      return {$: "Listed"};
    }
  }
}

function $select_status(_here_0, _found_0, _other_0) {
  if (_here_0) {
    return _found_0;
  } else {
    return _other_0;
  }
}

function $lookup(_rows_0, _trip_0, _day_0, _seq_0) {
  if (_rows_0.$ === "Nil") {
    return {$: "Listed"};
  } else {
    const _t_0 = _rows_0["head"];
    const _id_0 = _t_0["trip"];
    const _date_0 = _t_0["day"];
    const _cancelled_0 = _t_0["cancelled"];
    const _stops_0 = _t_0["skips"];
    const _rest_0 = _rows_0["tail"];
    const _matches_0 = $$Bool_and($$Nat_is_eq(_id_0, _trip_0), $$Nat_is_eq(_date_0, _day_0));
    return $select_status(_matches_0, $$classify(_cancelled_0, $$includes(_stops_0, _seq_0)), $$lookup(_rest_0, _trip_0, _day_0, _seq_0));
  }
}

function $read_frame(_frame_0, _trip_0, _day_0, _seq_0) {
  const _rows_0 = _frame_0["rows"];
  return $lookup(_rows_0, _trip_0, _day_0, _seq_0);
}

function $departure(_history_0, _trip_0, _day_0, _seq_0) {
  return $read_frame($$latest(_history_0, {$: "Snapshot", "stamp": 0, "rows": {$: "Nil"}}), _trip_0, _day_0, _seq_0);
}

function $scheduled_epoch(_anchor_0, _hour_0, _minute_0, _second_0) {
  const _x_0 = (3600 );
  const _x_1 = nat_chk(_minute_0 * 60);
  const _x_2 = nat_chk(_hour_0 * _x_0);
  const _x_3 = nat_chk(_x_1 + _second_0);
  const _x_4 = nat_chk(_x_2 + _x_3);
  return nat_chk(_anchor_0 + _x_4);
}

function $Nat_is_gt(_a_0, _b_0) {
  return $Cmp_is_gt(cmp_new(_a_0, _b_0));
}

function $Nat_is_eq(_a_0, _b_0) {
  return $Cmp_is_eq(cmp_new(_a_0, _b_0));
}

function $Bool_and(_a_0, _b_0) {
  if (!_a_0) {
    return false;
  } else {
    return _b_0;
  }
}

function $Cmp_is_gt(_c_0) {
  if (_c_0.$ === "GT") {
    return true;
  } else {
    return false;
  }
}

function $Cmp_is_eq(_c_0) {
  if (_c_0.$ === "EQ") {
    return true;
  } else {
    return false;
  }
}

const $$stamp = $stamp;
const $$newer = $newer;
const $$accept = $accept;
const $$Nat_is_eq = $Nat_is_eq;
const $$includes = $includes;
const $$Bool_and = $Bool_and;
const $$classify = $classify;
const $$lookup = $lookup;
const $$latest = $latest;export default {
  "newer": run_lib((a0,a1) => run_loop($newer(nat_in(a0),nat_in(a1))), 2),
  "stamp": run_lib((a0) => run_loop($stamp(a0)), 1),
  "choose": run_lib((a0,a1,a2) => run_loop($choose(a0,a1,a2)), 3),
  "accept": run_lib((a0,a1) => run_loop($accept(a0,a1)), 2),
  "latest": run_lib((a0,a1) => run_loop($latest(a0,a1)), 2),
  "includes": run_lib((a0,a1) => run_loop($includes(a0,nat_in(a1))), 2),
  "classify": run_lib((a0,a1) => run_loop($classify(a0,a1)), 2),
  "select_status": run_lib((a0,a1,a2) => run_loop($select_status(a0,a1,a2)), 3),
  "lookup": run_lib((a0,a1,a2,a3) => run_loop($lookup(a0,nat_in(a1),nat_in(a2),nat_in(a3))), 4),
  "read_frame": run_lib((a0,a1,a2,a3) => run_loop($read_frame(a0,nat_in(a1),nat_in(a2),nat_in(a3))), 4),
  "departure": run_lib((a0,a1,a2,a3) => run_loop($departure(a0,nat_in(a1),nat_in(a2),nat_in(a3))), 4),
  "scheduled_epoch": run_lib((a0,a1,a2,a3) => run_loop($scheduled_epoch(nat_in(a0),nat_in(a1),nat_in(a2),nat_in(a3))), 4),
};
