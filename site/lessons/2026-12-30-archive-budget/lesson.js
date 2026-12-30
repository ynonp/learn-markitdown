const scenarios = [
  {
    id: "demo",
    letter: "A",
    label: "Demonstrate",
    name: "parcel.zip",
    limits: { total: 10, member: 12, entries: 8, depth: 4 },
    content: "inner.zip [7 expanded bytes] → hello.txt = hello [5 bytes]",
    events: [
      { type: "copy", name: "inner.zip", bytes: 7, depth: 1, decision: "7 fits the 10-byte total and the member limit." },
      { type: "open", name: "inner.zip", depth: 2, decision: "Depth 2 is within max_depth 4; an existing budget is reused." },
      { type: "copy", name: "hello.txt", bytes: 5, depth: 2, decision: "5 is greater than the 3 bytes remaining, so this read is rejected before returning data." }
    ]
  },
  {
    id: "happy",
    letter: "B",
    label: "Happy path",
    title: "A small handoff fits",
    name: "briefing.zip",
    limits: { total: 10, member: 10, entries: 8, depth: 4 },
    content: "hello.txt = hello [5 bytes] + note.txt = notes [5 bytes]",
    change: "Use a fresh ordinary archive. Move both members through the reader without changing the shared total rule.",
    clue: "The walkthrough charged every expanded member to one counter. Five bytes plus five bytes exactly reaches a ten-byte limit; the check rejects only values greater than the limit.",
    events: [
      { type: "copy", name: "hello.txt", bytes: 5, depth: 1, content: "hello" },
      { type: "copy", name: "note.txt", bytes: 5, depth: 1, content: "notes" }
    ]
  },
  {
    id: "edge",
    letter: "C",
    label: "Edge case",
    title: "Change one limit, keep the files",
    name: "briefing.zip",
    limits: { total: 7, member: 10, entries: 8, depth: 4 },
    content: "hello.txt = hello [5 bytes] + note.txt = notes [5 bytes]",
    change: "Only max_total_bytes changes: 10 → 7. The same order and members now expose the total-budget boundary.",
    clue: "Compare with B before moving: after hello.txt, only two bytes remain. note.txt still produces five bytes, so the pre-read check fails.",
    events: [
      { type: "copy", name: "hello.txt", bytes: 5, depth: 1, content: "hello" },
      { type: "copy", name: "note.txt", bytes: 5, depth: 1, content: "notes" }
    ]
  },
  {
    id: "transfer",
    letter: "D",
    label: "Transfer",
    title: "A second boundary: nesting depth",
    name: "package.zip",
    limits: { total: 50, member: 20, entries: 8, depth: 1 },
    content: "inner.zip [6 expanded bytes] → message.txt = hello [5 bytes]",
    change: "The byte total is generous, but max_depth is 1. Decide which budget context the nested archive uses, then try to open it.",
    clue: "In A, opening the nested archive reused the current budget. The same context also means the inner archive sees the outer depth instead of starting from zero.",
    events: [
      { type: "copy", name: "inner.zip", bytes: 6, depth: 1 },
      { type: "open", name: "inner.zip", depth: 2 },
      { type: "copy", name: "message.txt", bytes: 5, depth: 2, content: "hello" }
    ]
  }
];

const excerpt = `with archive_context(self._archive_limits if limits is None else limits):
    return self._convert_with_context(...)

budget = _current_budget.get()
if budget is None:
    budget = _ArchiveBudget(limits or ArchiveLimits())

if info.file_size > budget.remaining:
    budget.fail("Archive total expansion limit exceeded")`;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function activeState(scenario) {
  return { used: 0, depth: 0, status: "running", path: [scenario.name], completed: 0 };
}

function failureFor(scenario, state, event) {
  if (event.type === "open" && event.depth > scenario.limits.depth) {
    return "Archive nesting depth limit exceeded";
  }
  if (event.type === "copy") {
    if (event.bytes > scenario.limits.member) return `Archive member size limit exceeded: '${event.name}'`;
    if (event.bytes > scenario.limits.total - state.used) return "Archive total expansion limit exceeded";
  }
  return null;
}

function applyEvent(scenario, state, event) {
  const failure = failureFor(scenario, state, event);
  if (failure) {
    state.status = "failed";
    state.error = failure;
    state.path.push(`${event.type === "open" ? "open" : "read"} ${event.name} → STOP`);
    return;
  }
  if (event.type === "copy") {
    state.used += event.bytes;
    state.depth = Math.max(state.depth, event.depth || 0);
    state.path.push(`read ${event.name} (+${event.bytes})`);
  } else {
    state.depth = event.depth;
    state.path.push(`open ${event.name} (depth ${event.depth})`);
  }
  state.completed += 1;
  if (state.completed === scenario.events.length) state.status = "success";
}

function simulate(scenario) {
  const state = activeState(scenario);
  for (const event of scenario.events) {
    applyEvent(scenario, state, event);
    if (state.status === "failed") break;
  }
  return state;
}

function formatResult(scenario, state) {
  if (state.status === "failed") {
    return `ArchiveLimitExceeded\n${state.error}`;
  }
  const members = scenario.events.filter(event => event.type === "copy" && event.content);
  return [`Content from the zip file \`${scenario.name}\`:`, ...members.flatMap(event => ["", `## File: ${event.name}`, "", event.content])].join("\n");
}

const demo = scenarios[0];
let demoStep = 0;
const demoStates = [activeState(demo)];
for (const event of demo.events) {
  const next = structuredClone(demoStates.at(-1));
  applyEvent(demo, next, event);
  demoStates.push(next);
}
demoStates.push(structuredClone(demoStates.at(-1)));

const demoFrames = [
  {
    label: "Public entry",
    function: "MarkItDown._convert()",
    incoming: `${demo.name} + ArchiveLimits(max_total_bytes=10)`,
    decision: "A conversion has not started, so archive_context creates the first _ArchiveBudget.",
    output: "One budget: 0 / 10 bytes, depth 0"
  },
  {
    label: "Outer copy",
    function: "ZipConverter.convert() → open_archive()",
    incoming: "inner.zip produces 7 expanded bytes",
    decision: demo.events[0].decision,
    output: "Shared budget becomes 7 / 10 bytes"
  },
  {
    label: "Nested handoff",
    function: "MarkItDown.convert_stream() → ZipConverter.convert()",
    incoming: "inner.zip is routed to the converter list at depth 2",
    decision: demo.events[1].decision,
    output: "Same budget stays at 7 / 10 bytes"
  },
  {
    label: "Deciding check",
    function: "ArchiveReader._chunks()",
    incoming: "hello.txt asks for 5 bytes; remaining = 3",
    decision: demo.events[2].decision,
    output: "No bytes from hello.txt are copied"
  },
  {
    label: "Returned result",
    function: "archive_context() → public caller",
    incoming: "A terminal ArchiveLimitExceeded state",
    decision: "archive_context checks the budget again before exit. A caught or wrapped failure cannot become a partial success.",
    output: "ArchiveLimitExceeded: Archive total expansion limit exceeded"
  }
];

function stateHtml(state, limits) {
  const percent = Math.min(100, Math.round(state.used / limits.total * 100));
  return `
    <div class="budget-meter"><span style="width:${percent}%"></span></div>
    <div class="stats"><b>${state.used}</b> / ${limits.total} expanded bytes <span>remaining ${Math.max(0, limits.total - state.used)}</span><span>depth ${state.depth}</span></div>`;
}

function showDemo(index) {
  demoStep = Math.max(0, Math.min(index, demoFrames.length - 1));
  const frame = demoFrames[demoStep];
  const state = demoStates[demoStep];
  document.querySelector("#demo-count").textContent = `Step ${demoStep + 1} of ${demoFrames.length}`;
  document.querySelector("#demo-input").innerHTML = `<b>Fixed input A</b><code>${escapeHtml(demo.content)}</code><span>max_total_bytes = ${demo.limits.total}</span>`;
  document.querySelector("#demo-nav").innerHTML = demoFrames.map((item, position) => `<button type="button" data-demo-step="${position}" class="${position === demoStep ? "active" : ""}" ${position === demoStep ? 'aria-current="step"' : ""}><span>${position + 1}</span>${escapeHtml(item.label)}</button>`).join("");
  document.querySelector("#demo-card").innerHTML = `
    <p class="step-label">${escapeHtml(frame.label)}</p>
    <h3>${escapeHtml(frame.function)}</h3>
    <dl><dt>Incoming value</dt><dd>${escapeHtml(frame.incoming)}</dd><dt>Decision</dt><dd>${escapeHtml(frame.decision)}</dd><dt>Resulting state</dt><dd><strong>${escapeHtml(frame.output)}</strong></dd></dl>
    ${stateHtml(state, demo.limits)}
    <div class="path"><b>Visible path</b>${state.path.map(value => `<span>${escapeHtml(value)}</span>`).join("")}</div>
    <p class="excerpt-label">Key real excerpt · <code>_markitdown.py</code>, <code>_archive.py</code></p>
    <pre aria-label="Pseudocode"><b>PSEUDOCODE</b>\nif current_budget exists:\n    reuse it\nelse:\n    create budget\n\nif member_bytes &gt; remaining_bytes:\n    raise ArchiveLimitExceeded\n\n<b>REAL EXCERPT</b>\n${escapeHtml(excerpt)}</pre>`;
  document.querySelector("#demo-prev").disabled = demoStep === 0;
  document.querySelector("#demo-next").disabled = demoStep === demoFrames.length - 1;
  document.querySelectorAll("[data-demo-step]").forEach(button => button.addEventListener("click", () => showDemo(Number(button.dataset.demoStep))));
}

const practiceScenarios = scenarios.slice(1);
let round = 0;
let gameState = activeState(practiceScenarios[round]);
let awaitingPolicy = false;
let mistakes = 0;

function outcomeText(scenario, state) {
  if (state.status === "failed") return `<strong class="stop">Stopped</strong><code>${escapeHtml(state.error)}</code><p>No partial Markdown is returned.</p>`;
  if (state.status === "success") return `<strong class="ok">Result ready</strong><pre>${escapeHtml(formatResult(scenario, state))}</pre>`;
  return `<strong>Waiting for the next archive move</strong><p>${escapeHtml(scenario.clue)}</p>`;
}

function renderGame() {
  const scenario = practiceScenarios[round];
  const expected = simulate(scenario);
  const event = scenario.events[gameState.completed];
  const finished = gameState.status === "success" || gameState.status === "failed";
  const path = gameState.path.map((part, index) => `<li ${index === gameState.path.length - 1 ? 'class="current"' : ""}>${escapeHtml(part)}</li>`).join("");
  let action = "";
  if (!finished && event.type === "open" && scenario.id === "transfer") {
    awaitingPolicy = true;
    action = `<div class="policy"><p><b>Prediction move:</b> Which state should the nested archive use?</p><div class="button-row"><button type="button" data-policy="fresh">Start a fresh budget at depth 0</button><button class="primary" type="button" data-policy="shared">Reuse the current budget</button></div></div>`;
  } else if (!finished) {
    action = `<button class="move primary" type="button" data-move>Move <b>${escapeHtml(event.name)}</b> to ArchiveReader → <small>${event.type === "copy" ? `charge ${event.bytes} bytes` : `enter depth ${event.depth}`}</small></button>`;
  } else {
    action = `<button class="move reveal" type="button" data-advance>${round === practiceScenarios.length - 1 ? "Finish the lesson →" : "Compare the next case →"}</button>`;
  }

  document.querySelector("#game").innerHTML = `
    <article class="round" data-scenario="${scenario.id}">
      <div class="round-heading"><div><p class="round-label">${scenario.letter} · ${escapeHtml(scenario.label)}</p><h3>${escapeHtml(scenario.title)}</h3></div><span class="file">${escapeHtml(scenario.name)}</span></div>
      <p>${escapeHtml(scenario.change)}</p>
      <div class="scenario-input"><b>Input</b><code>${escapeHtml(scenario.content)}</code><small>max_member_bytes ${scenario.limits.member} · max_total_bytes ${scenario.limits.total} · max_depth ${scenario.limits.depth}</small></div>
      <div class="play-board">
        <div class="queue"><b>Archive queue</b>${scenario.events.map((item, index) => `<div class="member ${index < gameState.completed ? "done" : index === gameState.completed ? "active" : "waiting"}"><span>${item.type === "open" ? "open" : `+${item.bytes}`}</span><strong>${escapeHtml(item.name)}</strong><small>${item.type === "open" ? "nested archive" : `depth ${item.depth}`}</small></div>`).join("")}</div>
        <div class="reader"><b>ArchiveReader</b>${stateHtml(gameState, scenario.limits)}<ol class="game-path">${path}</ol>${action}</div>
        <div class="preview"><b>Current preview</b>${outcomeText(scenario, gameState)}</div>
      </div>
      <div id="hint" class="hint"><b>Earlier clue</b>${escapeHtml(scenario.clue)}</div>
      <div class="actions"><button type="button" class="reset">Reset this case</button></div>
    </article>`;
  document.querySelector("[data-move]")?.addEventListener("click", makeMove);
  document.querySelectorAll("[data-policy]").forEach(button => button.addEventListener("click", () => choosePolicy(button.dataset.policy, scenario)));
  document.querySelector("[data-advance]")?.addEventListener("click", advanceRound);
  document.querySelector(".reset").addEventListener("click", resetRound);
}

function makeMove() {
  const scenario = practiceScenarios[round];
  const event = scenario.events[gameState.completed];
  applyEvent(scenario, gameState, event);
  renderGame();
  if (gameState.status === "failed") document.querySelector(".reveal").focus();
  else document.querySelector("[data-move], [data-policy], .reveal")?.focus();
}

function choosePolicy(policy, scenario) {
  const hint = document.querySelector("#hint");
  if (policy === "fresh") {
    mistakes += 1;
    hint.className = "hint missed";
    hint.innerHTML = `<b>Missed clue: reuse, not reset</b><p>In A, <code>archive_context</code> read the current <code>ContextVar</code>. It creates a budget only when none exists. A fresh budget would forget both bytes and depth from the outer archive.</p><button type="button" data-retry>Try the handoff again — full credit</button>`;
    hint.querySelector("[data-retry]").addEventListener("click", () => { renderGame(); document.querySelector('[data-policy="shared"]')?.focus(); });
    return;
  }
  awaitingPolicy = false;
  const event = scenario.events[gameState.completed];
  applyEvent(scenario, gameState, event);
  renderGame();
  document.querySelector("[data-move], .reveal")?.focus();
}

function updateProgress() {
  document.querySelector("#practice-progress").textContent = `${round} of ${practiceScenarios.length} discoveries`;
  document.querySelector("#progress-fill").style.width = `${round / practiceScenarios.length * 100}%`;
}

function resetRound() {
  gameState = activeState(practiceScenarios[round]);
  awaitingPolicy = false;
  renderGame();
}

function advanceRound() {
  round += 1;
  updateProgress();
  if (round < practiceScenarios.length) {
    gameState = activeState(practiceScenarios[round]);
    renderGame();
    document.querySelector(".round h3").focus?.();
    return;
  }
  showFinish();
}

function showFinish() {
  document.querySelector("#practice-progress").textContent = `${practiceScenarios.length} of ${practiceScenarios.length} discoveries`;
  document.querySelector("#progress-fill").style.width = "100%";
  const comparison = ["happy", "edge", "transfer"].map(id => {
    const scenario = scenarios.find(item => item.id === id);
    const result = simulate(scenario);
    return `<li><b>${scenario.name}</b><span>${result.status === "success" ? `${result.used} bytes → Markdown` : result.error}</span></li>`;
  }).join("");
  document.querySelector("#game").innerHTML = `
    <div class="finish"><div class="seal">3/3</div><p class="round-label">DISCOVERIES COMPLETE</p><h3>You can locate and predict the archive boundary</h3><p>The budget is one shared object for the conversion. Every nested reader spends from it, checks its own limits, and records terminal failure in that same object.</p><ul class="comparison">${comparison}</ul><div class="recap"><b>Rule</b><p><code>MarkItDown._convert</code> enters <code>archive_context</code>. Nested <code>open_archive</code> calls reuse its <code>_ArchiveBudget</code>. <code>ArchiveReader._chunks</code> rejects a member when per-member, compression-ratio, or remaining-total limits are too small; <code>open_archive</code> also checks entry count and depth.</p></div><div class="finish-actions"><button type="button" class="replay">Replay the lesson</button><a href="../../">Back to the catalog</a></div></div>`;
  document.querySelector(".replay").addEventListener("click", replay);
  document.querySelector(".replay").focus();
}

function replay() {
  demoStep = 0;
  round = 0;
  mistakes = 0;
  gameState = activeState(practiceScenarios[round]);
  awaitingPolicy = false;
  showDemo(0);
  updateProgress();
  renderGame();
}

document.querySelector("#demo-prev").addEventListener("click", () => showDemo(demoStep - 1));
document.querySelector("#demo-next").addEventListener("click", () => showDemo(demoStep + 1));
showDemo(0);
updateProgress();
renderGame();
