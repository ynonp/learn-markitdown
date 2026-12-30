const questions = [
  {
    kind: "Predict",
    title: "Which converter runs first?",
    prompt: "CsvConverter and a plugin are both priority 0, and both accept the stream. The plugin is registered second. Who gets the first conversion attempt?",
    excerpt: `self.register_converter(CsvConverter())
self.register_converter(PluginConverter())

# register_converter:
self._converters.insert(0, ConverterRegistration(...))

sorted_registrations = sorted(self._converters,
                              key=lambda x: x.priority)`,
    path: "_markitdown.py · enable_builtins(), register_converter(), _convert_with_context()",
    choices: [
      ["The plugin", "Insert-at-zero makes the newer registration first; stable sorting preserves that tie order."],
      ["CsvConverter", "CsvConverter was registered first, but new registrations are inserted at the front."],
      ["Both in parallel", "Dispatch is sequential: the first converter to return a result ends the attempt."],
      ["Whichever has a longer extension list", "Registration order and priority decide dispatch; extension checks happen inside accepts()." ]
    ],
    correct: 0,
    insight: "Lower numeric priority wins. At the same priority, the newest registration is first because register_converter inserts at index 0 and Python's sort is stable."
  },
  {
    kind: "Debug",
    title: "Why did a PDF become plain text?",
    prompt: "A caller labels a PDF stream with extension .txt. Detection recognizes PDF content, but the guesses conflict. Which guess reaches the converters first?",
    excerpt: `if compatible:
    guesses.append(merged_stream_info)
else:
    guesses.append(enhanced_guess)       # caller's .txt hint
    guesses.append(content_guess)        # detected PDF

for stream_info in stream_info_guesses + [StreamInfo()]:
    for converter_registration in sorted_registrations:`,
    path: "_markitdown.py · _get_stream_info_guesses(), _convert_with_context()",
    choices: [
      ["The detected PDF guess", "Detection is only tried second when its signature conflicts with the supplied hint."],
      ["The caller's enhanced .txt guess", "Correct: incompatible guesses are queued caller hint first, content detection second."],
      ["An empty StreamInfo guess", "The empty fallback is appended after all generated guesses."],
      ["A merged .txt/PDF guess", "Conflicting metadata is kept as two ordered guesses instead of being merged." ]
    ],
    correct: 1,
    insight: "Guess order is outside converter order. If the .txt guess lets PlainTextConverter return successfully, dispatch never reaches the PDF guess—even though PDF has a more specific converter priority."
  },
  {
    kind: "Trace",
    title: "A converter fails after accepting",
    prompt: "PdfConverter accepts the stream but raises MissingDependencyException. What must happen for dispatch to try the next candidate safely?",
    excerpt: `try:
    res = converter.convert(file_stream, stream_info, **kwargs)
except ResourceLimitExceeded:
    raise
except Exception:
    failed_attempts.append(...)
finally:
    file_stream.seek(cur_pos)

if res is not None:
    return res`,
    path: "_markitdown.py · _convert_with_context(); _base_converter.py · DocumentConverter.accepts",
    choices: [
      ["Continue from the converter's final cursor position", "That would hand the next converter truncated or displaced input and violates the shared-position invariant."],
      ["Convert the exception into a successful empty result", "Dispatch never treats failures as successful conversion results."],
      ["Rewind to the saved position, record the failure, then continue", "That preserves the stream contract and permits another converter or guess to try."],
      ["Stop every time an accepted converter raises", "Only ResourceLimitExceeded stops immediately; ordinary exceptions are recorded for fallback." ]
    ],
    correct: 2,
    insight: "accepts() must preserve the cursor itself, and dispatch rewinds after every conversion attempt. If all candidates fail, accumulated failures become FileConversionException; if none accept, UnsupportedFormatException is raised."
  },
  {
    kind: "Transfer",
    title: "Place a specialized plugin",
    prompt: "Your plugin parses one uncommon format. Built-in specific converters use priority 0; generic text, HTML, and ZIP converters use 10. Which registration priority best preserves a chance for specific built-ins while outranking generic fallbacks?",
    excerpt: `PRIORITY_SPECIFIC_FILE_FORMAT = 0.0
PRIORITY_GENERIC_FILE_FORMAT = 10.0

# lower values are tried first
md.register_converter(MyPlugin(), priority=?)`,
    path: "_markitdown.py · priority constants and register_converter() docstring",
    choices: [
      ["Priority 10", "At 10 it may lose to a generic converter of the same priority based on registration order."],
      ["Priority 100", "Higher numbers run later, so catch-all converters may consume the stream first."],
      ["Priority -1", "That outranks even specific built-ins, which is unnecessary for a plugin that should only narrowly accept its own format."],
      ["Priority 5", "This runs after built-in specific converters (0) and before generic fallbacks (10)."]
    ],
    correct: 3,
    insight: "Priority 5 is the documented middle ground. The plugin still needs a narrow accepts() check; priority cannot make a converter safe if it claims inputs it cannot handle."
  }
];

let current = 0;
let score = 0;
let solved = false;
let attemptedWrong = false;
let completed = false;

const root = document.querySelector("#question");
const progress = document.querySelector("#progress");
const scoreLabel = document.querySelector("#score");
const meter = document.querySelector("#meter-fill");

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function updateStatus() {
  progress.textContent = completed ? "Lesson complete" : `Challenge ${current + 1} of ${questions.length}`;
  scoreLabel.textContent = `Score ${score} / ${questions.length}`;
  meter.style.width = `${completed ? 100 : ((current + 1) / questions.length) * 100}%`;
}

function renderQuestion() {
  const question = questions[current];
  solved = false;
  attemptedWrong = false;
  root.innerHTML = `
    <p class="kicker">${escapeHtml(question.kind)}</p>
    <h2 class="prompt">${escapeHtml(question.title)}</h2>
    <p class="context">${escapeHtml(question.prompt)}</p>
    <pre aria-label="Relevant source excerpt">${escapeHtml(question.excerpt)}</pre>
    <p class="context"><code>${escapeHtml(question.path)}</code></p>
    <fieldset>
      <legend>${escapeHtml(question.title)}</legend>
      <div class="choices">${question.choices.map((choice, index) => `
        <button class="choice" type="button" data-choice="${index}">
          <span class="letter">${String.fromCharCode(65 + index)}</span>
          <span>${escapeHtml(choice[0])}</span>
        </button>`).join("")}
      </div>
    </fieldset>
    <div id="feedback" tabindex="-1"></div>
  `;
  root.querySelectorAll(".choice").forEach(button => button.addEventListener("click", () => answer(Number(button.dataset.choice))));
  updateStatus();
  root.querySelector(".choice").focus();
}

function answer(index) {
  if (solved) return;
  const question = questions[current];
  const correct = index === question.correct;
  const buttons = [...root.querySelectorAll(".choice")];
  const feedback = root.querySelector("#feedback");
  const message = correct ? question.insight : question.choices[index][1];

  buttons[index].classList.add(correct ? "correct" : "wrong");
  if (correct) {
    solved = true;
    buttons.forEach(button => button.disabled = true);
    if (!attemptedWrong) score += 1;
    scoreLabel.textContent = `Score ${score} / ${questions.length}`;
  } else {
    attemptedWrong = true;
  }

  feedback.className = `feedback ${correct ? "good" : "bad"}`;
  feedback.innerHTML = `<strong>${correct ? "Trace complete" : "Try that path again"}</strong>${escapeHtml(message)}`;
  feedback.focus();

  if (correct) {
    const actions = document.createElement("div");
    actions.className = "actions";
    const next = document.createElement("button");
    next.className = "next";
    next.type = "button";
    next.textContent = current === questions.length - 1 ? "Finish lesson →" : "Next challenge →";
    next.addEventListener("click", nextQuestion);
    actions.append(next);
    feedback.append(actions);
  } else {
    buttons[index].disabled = true;
    const actions = document.createElement("div");
    actions.className = "actions";
    const retry = document.createElement("button");
    retry.className = "retry";
    retry.type = "button";
    retry.textContent = "Choose another answer";
    retry.addEventListener("click", () => {
      feedback.replaceChildren();
      feedback.className = "";
      buttons.filter(button => !button.classList.contains("wrong")).find(button => !button.disabled)?.focus();
    });
    actions.append(retry);
    feedback.append(actions);
  }
}

function nextQuestion() {
  current += 1;
  if (current < questions.length) {
    renderQuestion();
    return;
  }
  completed = true;
  showFinish();
}

function showFinish() {
  updateStatus();
  const adjective = score === questions.length ? "Clean dispatch" : score >= 2 ? "Path traced" : "Keep tracing";
  root.innerHTML = `
    <div class="finish">
      <p class="kicker">Transfer exercise complete</p>
      <div class="badge">${score}/4</div>
      <h2 class="prompt">${adjective}</h2>
      <p class="context">You placed a plugin between specific and generic converters, diagnosed conflicting metadata, and followed fallback without losing stream position.</p>
      <div class="transfer"><strong>Next real code change</strong><p>Pick one converter you might add. Write two tests before implementing it: one proving its narrow <code>accepts()</code> boundary, and one proving a neighboring converter still gets the stream intact after your converter raises.</p></div>
      <div class="actions" style="justify-content:center">
        <button class="replay" type="button">Replay lesson</button>
        <a href="../../" class="retry">Back to lessons</a>
      </div>
    </div>
  `;
  root.querySelector(".replay").addEventListener("click", replay);
  root.querySelector(".replay").focus();
}

function replay() {
  current = 0;
  score = 0;
  completed = false;
  renderQuestion();
}

renderQuestion();
