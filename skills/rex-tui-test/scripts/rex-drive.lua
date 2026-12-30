-- Drive an existing disposable terminal. See SKILL.md for the JSON request.
-- rex do resolves even an implicit target. Check it against the launch IDs
-- before reading a screen or sending anything.
local args = rex.args
local function check_target(kind, expected, actual)
  if not expected or expected ~= actual then
    error("expected the full " .. kind .. "_id matching the Rex target", 0)
  end
end
check_target("session", args.session_id, rex.session_id)
check_target("block", args.block_id, rex.block_id)

local timeout = args.timeout
if timeout == nil then timeout = 5 end
if type(timeout) ~= "number" or timeout <= 0 then error("timeout must be positive seconds", 0) end

local function nonempty(value)
  return type(value) == "string" and value ~= ""
end

local function dimension(n)
  return type(n) == "number" and n >= 1 and n <= 65535 and n % 1 == 0
end

-- Reject malformed sequences before even the first keystroke.
local steps = args.steps
if type(steps) ~= "table" or #steps == 0 then error("expected a nonempty steps array", 0) end
local function valid_step(step)
  if type(step) ~= "table" then return false end
  local op, value = next(step)
  if not op or next(step, op) then return false end
  if op == "resize" then
    return type(value) == "table" and #value == 2 and dimension(value[1]) and dimension(value[2])
  elseif op == "keys" then
    if type(value) ~= "table" or #value == 0 then return false end
    for _, key in ipairs(value) do
      if not nonempty(key) then return false end
    end
    return true
  end
  return (op == "text" or op == "wait" or op == "capture") and nonempty(value)
end

local names = {}
for i, step in ipairs(steps) do
  if not valid_step(step) then error("invalid step " .. i, 0) end
  if step.capture then
    if names[step.capture] then error("duplicate capture at step " .. i, 0) end
    names[step.capture] = true
  end
end

local function terminal(method, params)
  local result, err = rex.call("com.superlogical.terminal." .. method, {
    session_id = args.session_id, block_id = args.block_id, args = params or {},
  })
  if err then error(err, 0) end
  return result
end

-- format includes scrollback and has no extra newline after the last row.
-- Retain only the visible rows, including empty ones, across chunk boundaries.
local function last_rows(text, rows)
  local reversed, pos = text:reverse(), 0
  for _ = 1, rows do
    pos = reversed:find("\n", pos + 1, true)
    if not pos then return text end
  end
  return text:sub(#text - pos + 2)
end

local function frame(size)
  local limit = 960 * 1024
  local reply = terminal("format", {format = "text", max_bytes = limit})
  local text = last_rows(reply.content, size.rows)
  local offset = #reply.content
  while reply.id and offset < reply.total do
    local part = terminal("blob_read", {id = reply.id, offset = offset, max_bytes = limit})
    if #part.data == 0 then error("incomplete terminal capture", 0) end
    offset = offset + #part.data
    text = last_rows(text .. part.data, size.rows)
  end
  return {columns = size.columns, rows = size.rows, text = text}
end

local function wait_for(step)
  -- Rex's Lua clock includes time spent in rex.sleep.
  local deadline = os.clock() + timeout
  while true do
    local size = terminal("size")
    local screen
    if step.resize then
      if size.columns == step.resize[1] and size.rows == step.resize[2] then return end
    else
      screen = frame(size)
      if screen.text:find(step.wait, 1, true) then return end
    end
    local remaining = deadline - os.clock()
    if remaining <= 0 then
      local expected = step.wait or table.concat(step.resize, "x")
      error(("timed out waiting for %q (%dx%d)\n%s"):format(
        expected, size.columns, size.rows, (screen or frame(size)).text), 0)
    end
    rex.sleep(math.min(0.1, remaining))
  end
end

local captures = {}
local function run(step)
  if step.text then
    terminal("write", {data = step.text})
  elseif step.keys then
    -- Use the CLI's key parser, including modifiers and press/release events.
    local cmd = {"rex", "send-key", "-s", args.session_id, "-b", args.block_id, "--"}
    for _, key in ipairs(step.keys) do cmd[#cmd + 1] = key end
    local result, err = rex.exec(cmd)
    if err then error(err, 0) end
    if not result.ok then error(result.stderr, 0) end
  elseif step.capture then
    captures[step.capture] = frame(terminal("size"))
  else
    if step.resize then
      terminal("resize", {columns = step.resize[1], rows = step.resize[2]})
    end
    wait_for(step)
  end
end

for i, step in ipairs(steps) do
  local ok, err = pcall(run, step)
  if not ok then error("step " .. i .. " (" .. next(step) .. "): " .. tostring(err), 0) end
end
return captures
