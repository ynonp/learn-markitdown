const DEMO_INPUT = [
  { id: "title", label: "# Quarterly plan", output: "# Quarterly plan", top: 0, left: 0, kind: "title" },
  { id: "callout", label: "Ship Friday", output: "Ship Friday", top: 100, left: 220 },
  { id: "summary", label: "Team is ready", output: "Team is ready", top: 100, left: 20 },
];

const HAPPY_INPUT = [
  { id: "title", label: "# Roadmap", output: "# Roadmap", top: 0, left: 0, kind: "title" },
  { id: "owner", label: "Owner: Mina", output: "Owner: Mina", top: 100, left: 220 },
  { id: "budget", label: "Budget: $8k", output: "Budget: $8k", top: 100, left: 20 },
];

const EDGE_INPUT = HAPPY_INPUT.map(shape => shape.id === "owner" ? { ...shape, top: 60, changed: true } : { ...shape });

const TRANSFER_INPUT = [
  { id: "note", label: "Ask for a decision.", output: "\n### Notes:\nAsk for a decision.", phase: "after-shapes", kind: "notes" },
  { id: "tail", label: "Next steps", output: "Next steps", top: 150, left: 0 },
  {
    id: "group", label: "Grouped callouts", top: 80, left: 10, kind: "group",
    children: [
      { id: "metric", label: "12 launches", output: "12 launches", top: 0, left: 0 },
      { id: "alert", label: "Escalate", output: "Escalate", top: -20, left: 0 },
    ],
  },
  { id: "title", label: "# Demo day", output: "# Demo day", top: 0, left: 0, kind: "title" },
];

const scenarios = [
  {
    id: "A",
    name: "Demonstrate",
    title: "Watch the same slide cross every handoff",
    prompt: "The opening input stays fixed. Step forward and back to see exactly where a PowerPoint shape becomes Markdown text.",
    teaching: "Rule 1: sort slide shapes by top first. Only when top values tie does left break the tie. Rule 2: route each sorted shape by its type; a group recursively repeats the same sort.",
    shapes: DEMO_INPUT,
  },
  {
    id: "B",
    name: "Happy path",
    title: "Build an ordinary slide's reading order",
    prompt: "A fresh roadmap slide has a title, then two boxes on the same row. Route the shapes in the order their sort keys produce.",
    teaching: "Earlier clue: B's top values tie at 100, so compare left. The package insertion order is not the answer.",
    shapes: HAPPY_INPUT,
  },
  {
    id: "C",
    name: "Edge case",
    title: "One coordinate moves; compare the paths",
    prompt: "This is B again, except Owner moved from top 100 to top 60. Route the shapes and find the exact point where the path diverges.",
    teaching: "Changed clue: 60 no longer ties 100. The left coordinate cannot win because top is the primary comparison.",
    shapes: EDGE_INPUT,
  },
  {
    id: "D",
    name: "Transfer",
    title: "Route a nested group, then decide about notes",
    prompt: "A group contains one child at negative top and one at zero. A non-empty speaker note waits separately. Build the complete slide output without copying B's path.",
    teaching: "Transfer clues: a group is one top-level sort item, its children repeat the coordinate sort, and non-empty notes are appended after all slide shapes.",
    shapes: TRANSFER_INPUT,
  },
];

const sourceExcerpt = `sorted_shapes = sorted(\n    slide.shapes,\n    key=lambda x: (\n        float("-inf") if x.top is None else x.top,\n        float("-inf") if x.left is None else x.left,\n    ),\n)\nfor shape in sorted_shapes:\n    get_shape_content(shape, **kwargs)`;

let current = 0;
let unlocked = 0;
let traceStep = 0;
let predictions = 0;
let completed = false;
let routeState = {};
const solved = new Set();

const panel = document.querySelector("#scenario-panel");
const nav = document.querySelector("#scenario-nav");
const progressLabel = document.querySelector("#progress-label");
const scoreLabel = document.querySelector("#score-label");
const progressFill = document.querySelector("#progress-fill");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function keyOf(shape) {
  return [shape.phase === "after-shapes" ? Infinity : shape.top ?? -Infinity, shape.phase === "after-shapes" ? Infinity : shape.left ?? -Infinity];
}

function sortShapes(shapes) {
  return [...shapes].sort((left, right) => {
    const [leftTop, leftLeft] = keyOf(left);
    const [rightTop, rightLeft] = keyOf(right);
    return leftTop - rightTop || leftLeft - rightLeft;
  });
}

function shapeLines(shape) {
  if (shape.children) return sortShapes(shape.children).flatMap(shapeLines);
  return shape.output ? [shape.output] : [];
}

function outputFor(shapes, withComment = true) {
  const lines = shapes.flatMap(shapeLines);
  const content = lines.join("\n");
  return withComment ? `<!-- Slide number: 1 -->\n${content}` : content;
}

function expectedRoute(scenario) {
  return sortShapes(scenario.shapes).map(shape => shape.id);
}

function actualIds(scenario) {
  return (routeState[scenario.id] || []).map(id => scenario.shapes.find(shape => shape.id === id)).filter(Boolean);
}

function markdownPreview(scenario) {
  return outputFor(actualIds(scenario));
}

function coordinates(shape) {
  if (shape.phase === "after-shapes") return "notes phase · after slide shapes";
  return `(top ${shape.top ?? "−∞"}, left ${shape.left ?? "−∞"})`;
}

function renderNav() {
  nav.innerHTML = scenarios.map((scenario, index) => `
    <button type="button" class="scenario-tab ${index === current ? "active" : ""} ${solved.has(scenario.id) || (scenario.id === "A" && unlocked > 0) ? "done" : ""}"
      data-scenario="${index}" ${index > unlocked ? "disabled" : ""} aria-current="${index === current ? "step" : "false"}">
      <span class="letter">${scenario.id}</span><span>${scenario.name}</span>
    </button>`).join("");
  nav.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
    current = Number(button.dataset.scenario);
    traceStep = 0;
    render();
  }));
}

function updateProgress() {
  progressLabel.textContent = completed ? "Lesson complete" : `${scenarios[current].id} · ${scenarios[current].name}`;
  scoreLabel.textContent = `${predictions} of 3 predictions solved`;
  progressFill.style.width = `${completed ? 100 : ((current + 1) / scenarios.length) * 100}%`;
}

function scenarioIntro(scenario) {
  const change = scenario.id === "C" ? '<span class="changed-chip">Owner top: 100 → 60</span>' : '<span class="rule-chip">Sort key: (top, left)</span>';
  return `<div class="scenario-intro"><div><h3>${escapeHtml(scenario.title)}</h3><p>${escapeHtml(scenario.prompt)}</p></div>${change}</div>
    <div class="teaching-note"><strong>${scenario.id === "A" ? "Learn before you route" : "Use this earlier clue"}</strong>${escapeHtml(scenario.teaching)}</div>`;
}

function slideBoard(shapes, activeId = "") {
  const maxTop = Math.max(180, ...shapes.filter(shape => shape.top !== undefined).map(shape => shape.top));
  const maxLeft = Math.max(240, ...shapes.filter(shape => shape.left !== undefined).map(shape => shape.left));
  const visualShapes = shapes.filter(shape => shape.top !== undefined || shape.phase !== undefined);
  return `<div class="slide">
    <div class="slide-head"><strong>Slide canvas</strong><small>coordinates are model values</small></div>
    <div class="slide-canvas">${visualShapes.map((shape, index) => {
      const topPercent = shape.phase === "after-shapes" ? 78 : Math.min(78, Math.max(5, (shape.top / maxTop) * 68 + 5));
      const leftPercent = shape.phase === "after-shapes" ? 52 : Math.min(56, Math.max(3, (shape.left / maxLeft) * 50 + 3));
      const done = routeState[scenarios[current].id]?.includes(shape.id);
      return `<div class="shape ${escapeHtml(shape.kind || "")} ${shape.id === activeId ? "active" : ""} ${done ? "done" : ""}"
        style="top:${topPercent}%;left:${leftPercent}%;${shape.phase ? "width:38%;" : ""}">
        <small>${coordinates(shape)}</small><strong>${escapeHtml(shape.label)}</strong>${shape.children ? `<small>${shape.children.length} nested children</small>` : ""}
      </div>`;
    }).join("")}</div>
  </div>`;
}

function traceStages(scenario) {
  const actual = sortShapes(scenario.shapes);
  const order = actual.map(shape => shape.label).join(" → ");
  return [
    {
      fn: "MarkItDown.convert()",
      incoming: "deck.pptx",
      decision: "The .pptx extension becomes StreamInfo and enters converter dispatch.",
      state: "extension=.pptx; conversion is in progress",
      active: "",
    },
    {
      fn: "PptxConverter.accepts()",
      incoming: "StreamInfo(extension='.pptx')",
      decision: "The extension is in ACCEPTED_FILE_EXTENSIONS, so this converter can handle it.",
      state: "PptxConverter returns True",
      active: "",
    },
    {
      fn: "PptxConverter.convert()",
      incoming: "title, callout, summary — package/insertion order",
      decision: `Sort by (top, left). 0 < 100; at top 100, left 20 < left 220.`,
      state: order,
      active: "summary",
    },
    {
      fn: "get_shape_content()",
      incoming: order,
      decision: "The title becomes # text; ordinary text frames append their text in this order.",
      state: "Markdown buffer has all three lines",
      active: "callout",
    },
    {
      fn: "DocumentConverterResult",
      incoming: "Markdown buffer after this slide",
      decision: "Return the buffer because there is no non-empty notes section to append.",
      state: outputFor(actual),
      active: "",
    },
  ];
}

function renderDemo(scenario) {
  const steps = traceStages(scenario);
  const stage = steps[traceStep];
  const pseudo = traceStep === 0
    ? "convert(source)\n  -> guess StreamInfo from '.pptx'\n  -> dispatch candidate converters"
    : traceStep === 1
      ? "if extension in [\".pptx\"]:\n  accepts = True\n  call PptxConverter.convert(stream)"
      : traceStep === 2
        ? "shapes = sort(shapes, key=(top, left))\nfor shape in shapes:\n  get_shape_content(shape)"
        : traceStep === 3
          ? "for sorted_shape in shapes:\n  if shape is slide.title: emit '# ' + text\n  elif shape.has_text_frame: emit text"
          : "return DocumentConverterResult(markdown=buffer)";
  panel.innerHTML = `${scenarioIntro(scenario)}
    <div class="trace-layout">
      ${slideBoard(scenario.shapes, stage.active)}
      <div class="code-card">
        <div class="card-head"><strong>Active function</strong><small>step ${traceStep + 1} / ${steps.length}</small></div>
        <div class="trace-code">
          <span class="stage">Function handoff</span><h3>${escapeHtml(stage.fn)}</h3>
          <dl><dt>Incoming</dt><dd>${escapeHtml(stage.incoming)}</dd><dt>Decision</dt><dd>${escapeHtml(stage.decision)}</dd><dt>Resulting state</dt><dd>${stage.fn === "DocumentConverterResult" ? "Preview below" : escapeHtml(stage.state)}</dd></dl>
        </div>
        <div class="source-excerpt"><p>Real source excerpt · _pptx_converter.py · PptxConverter.convert</p><pre>${escapeHtml(sourceExcerpt)}</pre><p style="margin-top:10px">PSEUDOCODE</p><pre>${escapeHtml(pseudo)}</pre></div>
        ${stage.fn === "DocumentConverterResult" ? `<div class="output-final"><strong>Actual output</strong><pre>${escapeHtml(stage.state)}</pre></div>` : ""}
      </div>
    </div>
    <div class="trace-actions">
      <button type="button" class="secondary" id="trace-back" ${traceStep === 0 ? "disabled" : ""}>← Previous state</button>
      <button type="button" class="primary" id="trace-forward">${traceStep === steps.length - 1 ? "Continue to B →" : "Next state →"}</button>
    </div>`;
  document.querySelector("#trace-back").addEventListener("click", () => { traceStep -= 1; renderDemo(scenario); });
  document.querySelector("#trace-forward").addEventListener("click", () => {
    if (traceStep < steps.length - 1) traceStep += 1;
    else {
      unlocked = Math.max(unlocked, 1);
      current = 1;
      render();
      return;
    }
    renderDemo(scenario);
  });
}

function cardButton(shape) {
  return `<button class="route-card ${escapeHtml(shape.kind || "")}" type="button" draggable="true" data-route="${shape.id}">
    <strong>${escapeHtml(shape.label)}</strong><small>${escapeHtml(coordinates(shape))}</small>
  </button>`;
}

function routeCard(scenario, id) {
  const route = routeState[scenario.id] ||= [];
  if (!route.includes(id)) route.push(id);
  renderPractice(scenario);
}

function removeCard(scenario, index) {
  routeState[scenario.id].splice(index, 1);
  renderPractice(scenario);
}

function moveCard(scenario, index, delta) {
  const route = routeState[scenario.id];
  const target = index + delta;
  if (target < 0 || target >= route.length) return;
  [route[index], route[target]] = [route[target], route[index]];
  renderPractice(scenario);
}

function renderPractice(scenario) {
  const route = routeState[scenario.id] ||= [];
  const remaining = scenario.shapes.filter(shape => !route.includes(shape.id));
  const routeShapes = route.map(id => scenario.shapes.find(shape => shape.id === id)).filter(Boolean);
  panel.innerHTML = `${scenarioIntro(scenario)}
    <div class="practice-layout">
      ${slideBoard(scenario.shapes)}
      <div class="route-area">
        <div class="card-head"><strong>Route the shapes</strong><small>drag or click</small></div>
        <p class="route-help" style="margin:14px 14px 0;color:var(--muted);font-size:.86rem">Move each card into the route tray. The preview updates after every move; use the small arrows to correct it.</p>
        <div class="pool" data-drop-pool>${remaining.map(cardButton).join("") || '<span class="empty-pool">All cards routed ✓</span>'}</div>
        <div class="route-slots" aria-label="Your routed order" data-drop-route>${routeShapes.map((shape, index) => `
          <div class="slot-card"><span><i class="slot-number">${index + 1}</i>${escapeHtml(shape.label)}</span>
            <span class="slot-controls">
              <button type="button" data-move="${index}:-1" aria-label="Move ${escapeHtml(shape.label)} earlier">↑</button>
              <button type="button" data-move="${index}:1" aria-label="Move ${escapeHtml(shape.label)} later">↓</button>
              <button type="button" data-remove="${index}" aria-label="Remove ${escapeHtml(shape.label)} from route">×</button>
            </span>
          </div>`).join("") || '<span class="empty-pool">Drop or click the first card here</span>'}</div>
        <ul class="coordinates">${sortShapes(scenario.shapes).filter(shape => shape.top !== undefined).map(shape => `<li><span>${escapeHtml(shape.label)}</span><code>${coordinates(shape)}</code></li>`).join("")}</ul>
        <div class="actions" style="margin:14px">
          <button type="button" class="secondary" id="reset-route">Reset route</button>
          <button type="button" class="primary" id="check-route">Check my path</button>
        </div>
        <div id="feedback"></div>
      </div>
      <div class="preview-card">
        <div class="card-head"><strong>Your simulated Markdown</strong><small>live preview</small></div>
        <div class="preview-body"><p>This preview is generated from the order you constructed, not from hidden answer text.</p><pre>${escapeHtml(markdownPreview(scenario))}</pre></div>
      </div>
      ${scenario.id === "C" ? `<div class="preview-card"><div class="card-head"><strong>B → C divergence</strong><small>same slide, one move</small></div><div class="preview-body"><p>B sorted Owner at top 100, after Budget at top 100 / left 20. C compares top 60 first, so Owner moves ahead before left is considered.</p><pre>B: Budget → Owner\n\nC: Owner → Budget</pre></div></div>` : ""}
    </div>`;

  panel.querySelectorAll("[data-route]").forEach(button => {
    button.addEventListener("click", () => routeCard(scenario, button.dataset.route));
    button.addEventListener("dragstart", event => event.dataTransfer.setData("text/plain", button.dataset.route));
  });
  const routeZone = panel.querySelector("[data-drop-route]");
  routeZone.addEventListener("dragover", event => event.preventDefault());
  routeZone.addEventListener("drop", event => {
    event.preventDefault();
    routeCard(scenario, event.dataTransfer.getData("text/plain"));
  });
  panel.querySelectorAll("[data-remove]").forEach(button => button.addEventListener("click", () => removeCard(scenario, Number(button.dataset.remove))));
  panel.querySelectorAll("[data-move]").forEach(button => button.addEventListener("click", () => {
    const [index, delta] = button.dataset.move.split(":").map(Number);
    moveCard(scenario, index, delta);
  }));
  panel.querySelector("#reset-route").addEventListener("click", () => { routeState[scenario.id] = []; renderPractice(scenario); });
  panel.querySelector("#check-route").addEventListener("click", () => checkRoute(scenario));
}

function checkRoute(scenario) {
  const expected = expectedRoute(scenario);
  const actual = routeState[scenario.id] || [];
  const feedback = panel.querySelector("#feedback");
  if (actual.length !== expected.length) {
    feedback.className = "feedback bad";
    feedback.innerHTML = `<strong>One more routing decision</strong><p>You have ${actual.length} of ${expected.length} cards in the tray. Route every top-level shape; a group stays one card because it expands while rendering.</p>`;
    feedback.setAttribute("tabindex", "-1");
    feedback.focus();
    return;
  }
  const mismatch = expected.findIndex((id, index) => actual[index] !== id);
  if (mismatch >= 0) {
    const wrongId = actual[mismatch];
    const wrong = scenario.shapes.find(shape => shape.id === wrongId);
    const wanted = scenario.shapes.find(shape => shape.id === expected[mismatch]);
    const clue = wrong.phase === "after-shapes"
      ? "Speaker notes are a final phase, not a shape with slide coordinates. Put the note card after all slide shapes."
      : wanted.phase === "after-shapes"
        ? "The non-empty note is emitted only after the converter has visited every slide shape."
        : wrong.kind === "group" || wanted.kind === "group"
          ? `A group is sorted once at ${coordinates(wrong.kind === "group" ? wrong : wanted)}. When visited, it opens and sorts its children before the next top-level shape.`
          : `Compare ${escapeHtml(wrong.label)} at ${coordinates(wrong)} with ${escapeHtml(wanted.label)} at ${coordinates(wanted)}. Top is the first comparison; left is used only for a tie.`;
    feedback.className = "feedback bad";
    feedback.innerHTML = `<strong>Missed clue at position ${mismatch + 1}</strong><p>${clue} Your preview shows the consequence now. Keep manipulating the tray and retry for full credit.</p>`;
    feedback.setAttribute("tabindex", "-1");
    feedback.focus();
    return;
  }

  if (!solved.has(scenario.id)) {
    solved.add(scenario.id);
    predictions += 1;
  }
  if (scenario.id !== "D") unlocked = Math.max(unlocked, current + 1);
  feedback.className = "feedback good";
  feedback.innerHTML = `<strong>Path matched</strong><p>${scenario.id === "B"
    ? "At the only tie, top 100, left 20 routes Budget before Owner. That is the happy path."
    : scenario.id === "C"
      ? "C diverges at the very first comparison: Owner's top 60 now comes before Budget's top 100; left never decides this round."
      : "The group occupies one top-level position, its negative-top child renders first, then the tail, and finally the non-empty note heading."}</p>`;
  const actions = document.createElement("div");
  actions.className = "actions";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "primary";
  next.textContent = scenario.id === "D" ? "Finish lesson" : "Next scenario →";
  next.addEventListener("click", () => {
    if (scenario.id === "D") completed = true;
    else current += 1;
    render();
  });
  actions.append(next);
  feedback.append(actions);
  renderNav();
  updateProgress();
  feedback.setAttribute("tabindex", "-1");
  feedback.focus();
}

function renderFinish() {
  panel.innerHTML = `<div class="completion">
    <div class="completion-badge">3/3</div>
    <p class="eyebrow">DISCOVERY COMPLETE</p>
    <h3>You can predict PowerPoint reading order</h3>
    <p>You traced one request, built two fresh sort paths, and transferred the rule through a nested group and notes.</p>
    <div class="rule-summary"><strong>The rule</strong><p><code>PptxConverter.convert()</code> sorts each shape collection by <code>(top, left)</code>. It renders the sorted collection in order, recursively sorts group children, then appends non-empty notes. Missing coordinates use negative infinity.</p></div>
    <p><strong>Where to find it:</strong> <code>converters/_pptx_converter.py → PptxConverter.convert → sorted_shapes / get_shape_content</code></p>
    <div class="actions" style="justify-content:center">
      <button type="button" class="primary" id="replay">Replay from the top</button>
      <a class="secondary" href="../../">Back to lessons</a>
    </div>
  </div>`;
  document.querySelector("#replay").addEventListener("click", replay);
}

function replay() {
  current = 0;
  unlocked = 0;
  traceStep = 0;
  predictions = 0;
  completed = false;
  routeState = {};
  solved.clear();
  render();
}

function render() {
  renderNav();
  updateProgress();
  if (completed) {
    renderFinish();
    return;
  }
  const scenario = scenarios[current];
  if (scenario.id === "A") renderDemo(scenario);
  else renderPractice(scenario);
}

render();
