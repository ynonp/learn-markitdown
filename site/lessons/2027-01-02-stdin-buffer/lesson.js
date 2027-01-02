const scenarios = [
  {
    letter: "A", kind: "Demonstrate", title: "Follow the opening input",
    intro: "Use exactly the same stdin example from the opening. Step forward and backward through every handoff.",
    input: "<h1>Hello</h1>", hint: ".html", output: "# Hello", source: "pipe-backed stdin", seekable: false,
    chunks: ["<h1>", "Hello", "</h1>"],
    trace: [
      { fn: "__main__.main()", incoming: "bytes from stdin + StreamInfo(.html)", decision: "No filename: wrap stdin in _StdinReader", state: "source cursor 0; one-way pipe" },
      { fn: "MarkItDown.convert_stream()", incoming: "_StdinReader at cursor 0", decision: "stream.seekable() is false", state: "create an empty io.BytesIO buffer" },
      { fn: "bounded read loop", incoming: "3 bounded chunks", decision: "append every non-empty read; stop only at EOF", state: "buffer contains <h1>Hello</h1>" },
      { fn: "buffer.seek(0)", incoming: "complete, seekable buffer", decision: "re-enter convert_stream with StreamInfo(.html)", state: "converter cursor 0" },
      { fn: "_get_stream_info_guesses()", incoming: "complete buffer + .html hint", decision: "detection may peek because it restores cursor 0", state: "HTML guess reaches HtmlConverter" },
      { fn: "HtmlConverter.convert()", incoming: "complete buffer at cursor 0", decision: "parse h1 as Markdown", state: "result text is # Hello" }
    ],
    excerpt: "if not stream.seekable():\n    with io.BytesIO() as buffer:\n        while data := stream.read(65536):\n            buffer.write(data)\n        buffer.seek(0)\n        return self.convert_stream(buffer, ...)",
    sourcePath: "_markitdown.py · MarkItDown.convert_stream()",
    clue: "The CLI wraps stdin in a type whose inherited seekability reports false, so the input boundary—not the HTML converter—owns the copy."
  },
  {
    letter: "B", kind: "Happy path", title: "Route a CSV pipe",
    intro: "Fresh input, same rule. Choose the route before moving bytes, then build the replayable stream yourself.",
    input: "name,score\nAda,9\n", hint: ".csv", output: "| name | score |\n| --- | --- |\n| Ada | 9 |",
    source: "pipe-backed stdin", seekable: false, chunks: ["name,score\n", "Ada,9\n"], answer: "buffer",
    excerpt: "while data := stream.read(65536):\n    buffer.write(data)\nbuffer.seek(0)",
    sourcePath: "_markitdown.py · nonseekable branch",
    clue: "The source cannot seek. A converter may need the same bytes more than once, so hand it a rewindable copy."
  },
  {
    letter: "C", kind: "Edge case", title: "Compare an in-memory file",
    intro: "Only the source capability changed: the identical CSV now arrives in io.BytesIO, a seekable stream.",
    input: "name,score\nAda,9\n", hint: ".csv", output: "| name | score |\n| --- | --- |\n| Ada | 9 |",
    source: "io.BytesIO", seekable: true, chunks: ["name,score\n", "Ada,9\n"], answer: "keep",
    excerpt: "if not stream.seekable():\n    # copy only one-way input\nguesses = self._get_stream_info_guesses(file_stream=stream, ...)",
    sourcePath: "_markitdown.py · convert_stream() fast path",
    clue: "seekable() is true, so detection can save and restore the cursor without an extra full-input copy."
  },
  {
    letter: "D", kind: "Transfer", title: "Handle short reads without guessing",
    intro: "New HTML, same one-way boundary. The pipe returns unusually short reads; a short chunk is data, not necessarily the end.",
    input: "<p>Hi there</p>", hint: ".html", output: "Hi there", source: "short-reading pipe", seekable: false,
    chunks: ["<p>", "Hi", " t", "here", "</p>"], answer: "buffer",
    excerpt: "while data := stream.read(65536):\n    buffer.write(data)\n# empty bytes end the loop; a short read does not",
    sourcePath: "_markitdown.py · convert_stream()",
    clue: "65536 is a requested maximum, not a promise. Keep reading after every non-empty chunk; only b'' means EOF here."
  }
];

let active = 0;
let completed = new Set();
const root = document.querySelector("#scenario");
const nav = document.querySelector("#scenario-nav");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function updateChrome() {
  document.querySelector("#progress-label").textContent = `Scenario ${scenarios[active].letter} · ${active + 1} of 4`;
  document.querySelector("#progress-fill").style.width = `${((active + 1) / scenarios.length) * 100}%`;
  document.querySelector("#discoveries").textContent = `${completed.size} discover${completed.size === 1 ? "y" : "ies"}`;
  nav.innerHTML = scenarios.map((scenario, index) => `
    <button type="button" class="scenario-tab ${index === active ? "active" : ""} ${completed.has(index) ? "done" : ""}" data-index="${index}" ${index > active && !completed.has(index) ? "disabled" : ""}>
      <span>${scenario.letter}</span><span>${escapeHtml(scenario.kind)}</span>
    </button>`).join("");
  nav.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
    active = Number(button.dataset.index);
    renderScenario();
  }));
}

function heading(scenario) {
  const rule = active === 0
    ? "Do not ask a one-way stream to rewind. Copy it into memory, restore cursor zero, then begin detection."
    : active === 1
      ? "When stream.seekable() is false, move every chunk into a new io.BytesIO before conversion."
      : active === 2
        ? "Skip the copy only when the original object already supports reliable seeking."
        : "A short non-empty read does not end acquisition. Keep moving bytes until the read is empty.";
  const chip = scenario.letter === "C" ? "CHANGED: now seekable" : scenario.letter === "D" ? "NEW BOUNDARY: short reads" : "same .html/.csv rule";
  return `
    <div class="scenario-heading">
      <div><p class="eyebrow">Scenario ${scenario.letter} · ${escapeHtml(scenario.kind)}</p><h3>${escapeHtml(scenario.title)}</h3><p>${escapeHtml(scenario.intro)}</p></div>
      <span class="chip">${chip}</span>
    </div>
    <div class="input-strip"><div><small>Input · ${escapeHtml(scenario.source)}</small><code>${escapeHtml(scenario.input)}</code></div><div><small>Hint</small><code>${escapeHtml(scenario.hint)}</code></div></div>
    <div class="teach"><strong>Rule for this round</strong>${rule}</div>`;
}

function renderScenario() {
  updateChrome();
  if (active === 0) renderDemo(scenarios[0]);
  else renderPractice(scenarios[active]);
}

function renderDemo(scenario) {
  let step = 0;
  root.innerHTML = `${heading(scenario)}<div class="demo-grid">
    <div class="state-card"><div class="card-head"><small>Active handoff</small><b id="step-count">1 / ${scenario.trace.length}</b></div><div class="state" id="demo-state"></div><div class="controls"><button class="secondary" type="button" id="back">← Back</button><button class="primary" type="button" id="next">Next handoff →</button></div></div>
    <div><div class="source-card"><div class="card-head"><small>Live simulated state</small><span id="demo-cursor">cursor: 0</span></div><div class="lane-list"><div class="lane-row"><strong>Original pipe</strong><div class="bytes" id="pipe-bytes"></div></div><div class="lane-row"><strong>Memory buffer</strong><div class="bytes" id="buffer-bytes"></div></div><div class="lane-row"><strong>Output</strong><div class="bytes" id="output-bytes"></div></div></div></div><div class="preview"><div class="card-head"><small>Preview</small><span>same input throughout</span></div><div class="preview-body"><p id="demo-preview-label">Waiting for converter</p><pre id="demo-preview">—</pre></div></div></div>
  </div><div class="excerpt"><p>${escapeHtml(scenario.sourcePath)} · real excerpt</p><pre>${escapeHtml(scenario.excerpt)}</pre></div><div id="demo-feedback"></div>`;

  const state = root.querySelector("#demo-state");
  const pipe = root.querySelector("#pipe-bytes");
  const buffer = root.querySelector("#buffer-bytes");
  const output = root.querySelector("#output-bytes");
  const back = root.querySelector("#back");
  const next = root.querySelector("#next");

  function cards(count) {
    return scenario.chunks.map((chunk, index) => `<span class="byte ${index < count ? "current" : "pending"}">${escapeHtml(chunk)}</span>`).join("");
  }
  function draw() {
    const frame = scenario.trace[step];
    state.innerHTML = `<span class="fn">${escapeHtml(frame.fn)}</span><h3>${escapeHtml(frame.decision)}</h3><dl><dt>Incoming</dt><dd>${escapeHtml(frame.incoming)}</dd><dt>Resulting state</dt><dd>${escapeHtml(frame.state)}</dd></dl>`;
    root.querySelector("#step-count").textContent = `${step + 1} / ${scenario.trace.length}`;
    pipe.innerHTML = step < 1 ? cards(0) : step === 1 ? cards(1) : `<span class="cursor">source consumed</span>`;
    buffer.innerHTML = step >= 2 ? cards(scenario.chunks.length) : `<span class="cursor">empty</span>`;
    output.innerHTML = step === scenario.trace.length - 1 ? `<span class="byte current">${escapeHtml(scenario.output)}</span>` : `<span class="cursor">not returned yet</span>`;
    root.querySelector("#demo-cursor").textContent = step < 2 ? `cursor: ${step}` : step >= 3 && step < 5 ? "cursor: 0" : `cursor: ${scenario.input.length}`;
    root.querySelector("#demo-preview-label").textContent = step === scenario.trace.length - 1 ? "Actual HTML conversion" : "Conversion has not completed";
    root.querySelector("#demo-preview").textContent = step === scenario.trace.length - 1 ? scenario.output : "—";
    back.disabled = step === 0;
    next.textContent = step === scenario.trace.length - 1 ? "Finish demonstration" : "Next handoff →";
  }
  back.addEventListener("click", () => { step = Math.max(0, step - 1); draw(); });
  next.addEventListener("click", () => {
    if (step < scenario.trace.length - 1) { step += 1; draw(); return; }
    completed.add(0);
    root.querySelector("#demo-feedback").innerHTML = `<div class="feedback good"><strong>Boundary traced</strong><p>${escapeHtml(scenario.clue)} The opening input stayed unchanged from first byte to # Hello.</p><div class="actions"><button class="primary" type="button" id="to-b">Try a fresh CSV →</button><button class="secondary" type="button" id="replay-a">Replay A</button></div></div>`;
    root.querySelector("#to-b").addEventListener("click", () => { active = 1; renderScenario(); });
    root.querySelector("#replay-a").addEventListener("click", () => renderDemo(scenario));
    updateChrome();
  });
  draw();
}

function renderPractice(scenario) {
  let phase = "route";
  let moved = 0;
  let cursor = 0;
  let probed = false;
  let output = "";
  root.innerHTML = `${heading(scenario)}<div class="play-grid">
    <div class="lane"><div class="card-head"><small>Byte router</small><span>${scenario.seekable ? "seekable: yes" : "seekable: no"}</span></div><div class="lane-list"><div id="route-decision"></div><div class="lane-row"><strong>Source</strong><div class="bytes" id="practice-source"></div></div><div class="lane-row"><strong>Replayable stream</strong><div class="bytes" id="practice-stream"></div></div></div><div class="controls" id="practice-controls"></div></div>
    <div><div class="state-card"><div class="card-head"><small>Decision state</small><span id="practice-cursor">cursor 0</span></div><div class="state" id="practice-state"></div></div><div class="preview"><div class="card-head"><small>Result preview</small><span>updates with your actions</span></div><div class="preview-body"><pre id="practice-preview">—</pre></div></div></div>
  </div><div class="excerpt"><p>${escapeHtml(scenario.sourcePath)} · pseudocode, clearly labeled</p><pre>${escapeHtml(scenario.excerpt)}</pre></div><div id="practice-feedback"></div>`;

  const controls = root.querySelector("#practice-controls");
  const decision = root.querySelector("#route-decision");

  function setState(title, text) {
    root.querySelector("#practice-state").innerHTML = `<span class="fn">${escapeHtml(title)}</span><h3>${escapeHtml(text)}</h3><dl><dt>Source</dt><dd>${escapeHtml(scenario.source)}; ${scenario.seekable ? "can seek" : "cannot seek"}</dd><dt>Moved</dt><dd>${moved} of ${scenario.chunks.length} chunks</dd><dt>Cursor</dt><dd>${cursor} bytes</dd></dl>`;
  }
  function draw() {
    root.querySelector("#practice-source").innerHTML = scenario.chunks.map((chunk, index) => `<span class="byte ${index < moved ? "pending" : ""}">${escapeHtml(chunk)}</span>`).join("");
    root.querySelector("#practice-stream").innerHTML = moved
      ? scenario.chunks.slice(0, moved).map(chunk => `<span class="byte current">${escapeHtml(chunk)}</span>`).join("")
      : `<span class="cursor">${scenario.seekable && phase !== "route" ? "original stream at 0" : "empty buffer"}</span>`;
    root.querySelector("#practice-cursor").textContent = `cursor ${cursor}`;
    root.querySelector("#practice-preview").textContent = output || "—";
    if (phase === "route") {
      decision.innerHTML = `<div class="teach"><strong>Your decision: where does the input go?</strong>Move the source across the boundary by choosing a route.</div><div class="actions"><button class="route-button" type="button" data-route="buffer">Copy into a memory buffer</button><button class="route-button" type="button" data-route="keep">Keep the original stream</button></div>`;
      controls.replaceChildren();
      setState("MarkItDown.convert_stream()", "Check seekable() before handing bytes to detection.");
      root.querySelectorAll("[data-route]").forEach(button => button.addEventListener("click", () => route(button.dataset.route)));
    } else if (phase === "acquire") {
      decision.replaceChildren();
      controls.innerHTML = `<button class="primary" type="button" id="move-byte">${scenario.seekable ? "Advance original cursor" : "Read next chunk → buffer"}</button><button class="secondary" type="button" id="try-direct">${scenario.seekable ? "Rewind now" : "Try rewind before EOF"}</button>`;
      setState(scenario.seekable ? "Seekable fast path" : "Bounded acquisition loop", scenario.seekable ? "The original object remains usable; do not copy it just for detection." : "Move one chunk. Stop only after an empty read.");
      root.querySelector("#move-byte").addEventListener("click", moveChunk);
      root.querySelector("#try-direct").addEventListener("click", wrongRewind);
    } else if (phase === "probe") {
      decision.replaceChildren();
      controls.innerHTML = `<button class="secondary" type="button" id="probe">Peek at first bytes</button><button class="primary" type="button" id="rewind">Seek cursor to 0</button>`;
      setState("_get_stream_info_guesses()", "Detection may read because the stream can restore its cursor.");
      root.querySelector("#probe").addEventListener("click", probe);
      root.querySelector("#rewind").addEventListener("click", rewind);
    } else {
      decision.replaceChildren();
      controls.innerHTML = `<button class="primary" type="button" id="convert">Convert from cursor 0</button><button class="secondary" type="button" id="reset">Reset scenario</button>`;
      setState("Converter handoff", "The complete replayable input is back at cursor zero.");
      root.querySelector("#convert").addEventListener("click", convert);
      root.querySelector("#reset").addEventListener("click", () => renderPractice(scenario));
    }
  }

  function route(choice) {
    if (choice !== scenario.answer) {
      const wrong = choice === "keep"
        ? "A pipe is not a replayable file. At detection time, moving forward would strand later converters at a consumed cursor."
        : "This source already seeks. Copying preserves content but wastes the architectural property the fast path is designed to reuse.";
      root.querySelector("#practice-feedback").innerHTML = `<div class="feedback bad"><strong>Follow the clue and retry</strong><p>${wrong} <b>Clue:</b> ${escapeHtml(scenario.clue)}</p><div class="actions"><button class="secondary" id="retry-route" type="button">Choose route again</button></div></div>`;
      root.querySelector("#retry-route").addEventListener("click", () => root.querySelector("#practice-feedback").replaceChildren());
      return;
    }
    phase = "acquire";
    root.querySelector("#practice-feedback").replaceChildren();
    draw();
  }

  function moveChunk() {
    if (moved < scenario.chunks.length) {
      cursor += scenario.chunks[moved].length;
      moved += 1;
      output = `Read chunk ${moved}: ${scenario.chunks[moved - 1]}`;
      draw();
      if (scenario.letter === "D" && moved === 1) {
        root.querySelector("#practice-feedback").innerHTML = `<div class="feedback good"><strong>That was a short read, not EOF</strong><p>The first <code>read(65536)</code> returned only ${scenario.chunks[0].length} bytes. It was non-empty, so keep acquiring.</p></div>`;
      }
      return;
    }
    output = "read(65536) returned b'' → EOF";
    phase = "probe";
    draw();
  }

  function wrongRewind() {
    const message = scenario.seekable
      ? "The original stream can rewind, but first show detection advancing the cursor so the restore has visible work to do."
      : `The original pipe cannot honor a backward seek. Its consumed bytes are no longer available. <b>Clue:</b> ${escapeHtml(scenario.clue)}`;
    root.querySelector("#practice-feedback").innerHTML = `<div class="feedback bad"><strong>That path loses the precondition</strong><p>${message}</p></div>`;
  }
  function probe() {
    cursor = Math.min(scenario.input.length, 8);
    probed = true;
    output = "Detector peeked; cursor advanced";
    draw();
  }
  function rewind() {
    if (!probed) {
      root.querySelector("#practice-feedback").innerHTML = `<div class="feedback bad"><strong>Nothing to restore yet</strong><p>First peek at the stream, then rewind. This is the save → detect → seek invariant used by the real code.</p></div>`;
      return;
    }
    cursor = 0;
    output = "Cursor restored to 0";
    phase = "convert";
    draw();
  }
  function convert() {
    output = scenario.output;
    completed.add(active);
    root.querySelector("#practice-preview").textContent = output;
    const nextLabel = active < scenarios.length - 1 ? `Continue to ${scenarios[active + 1].letter} →` : "Finish lesson →";
    root.querySelector("#practice-feedback").innerHTML = `<div class="feedback good"><strong>Correct path, complete result</strong><p><b>Earlier clue:</b> ${escapeHtml(scenario.clue)} The result is the same because the converter always receives all bytes at cursor zero.</p><div class="actions"><button class="primary" type="button" id="next-scenario">${nextLabel}</button><button class="secondary" type="button" id="experiment">Reset and experiment</button></div></div>`;
    root.querySelector("#experiment").addEventListener("click", () => renderPractice(scenario));
    root.querySelector("#next-scenario").addEventListener("click", () => {
      if (active < scenarios.length - 1) { active += 1; renderScenario(); }
      else showCompletion();
    });
    updateChrome();
  }
  draw();
}

function showCompletion() {
  completed = new Set([0, 1, 2, 3]);
  updateChrome();
  root.innerHTML = `<div class="completion"><div class="completion-badge">4/4</div><p class="eyebrow">Conversion boundary mastered</p><h3>One-way source. Replayable handoff.</h3><p>When a stream cannot seek, MarkItDown acquires it in bounded reads into <code>io.BytesIO</code>, rewinds it, and starts detection. Seekable inputs skip the copy; short reads do not end acquisition.</p><div class="rule-summary"><strong>Where to find it</strong><br><code>__main__.py</code> wraps CLI stdin; <code>_markitdown.py</code> in <code>MarkItDown.convert_stream</code> makes the route; converters rely on the contract from <code>_base_converter.py</code>.</div><div class="actions" style="justify-content:center"><button class="primary" type="button" id="replay">Replay from A</button><a class="secondary" href="../../">Back to lessons</a></div></div>`;
  root.querySelector("#replay").addEventListener("click", () => { active = 0; completed = new Set(); renderScenario(); });
}

renderScenario();
