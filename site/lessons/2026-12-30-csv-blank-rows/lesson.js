const steps = [
  {
    kind: "1 · Value received",
    title: "The parser turns lines into records",
    text: "CsvConverter.convert reads the stream and hands it to Python's csv.reader. Empty lines become empty lists; normal lines become lists of fields.",
    value: `records = list(csv.reader(...))

[[], ["name", "score"], [], ["Ada", "7"],
 [], ["Lin", "9"], []]`,
    decision: "What changes? Nothing yet. The order and every blank record are still present.",
    next: "Next, the rows go to _trim_outer_blank_rows.",
    source: "_csv_converter.py · CsvConverter.convert"
  },
  {
    kind: "2 · Function active",
    title: "Find the first nonblank row",
    text: "_trim_outer_blank_rows scans with start. The first list is empty, so it advances. The first nonempty list is the header.",
    value: `start = 0
while not rows[start]: start += 1

header_index = 1`,
    decision: "The decision is on not rows[start]: an empty list counts as a blank record.",
    next: "The leading record is marked for removal, and the scan starts just after the header.",
    source: "_csv_converter.py · _trim_outer_blank_rows"
  },
  {
    kind: "3 · Function active",
    title: "Remove blanks immediately after the header",
    text: "The scan advances from the header's next row across only the blank run that touches it. Here that is row 2.",
    value: `start = header_index + 1  # 2
while start < len(rows) and not rows[start]:
    start += 1

start == 3`,
    decision: "Stop at row 3 because [\"Ada\", \"7\"] is nonempty. Do not search through the data for every blank row.",
    next: "Row 2 will be deleted with del rows[header_index + 1 : start].",
    source: "_csv_converter.py · _trim_outer_blank_rows"
  },
  {
    kind: "4 · Function active",
    title: "Walk backward from the end",
    text: "A separate end index moves left across blank records at the tail. The last record is empty; row 5 is not.",
    value: `end = len(rows)  # 7
while end > start and not rows[end - 1]:
    end -= 1

end == 6`,
    decision: "Only the trailing row is outside the table. The scan stops at the nonempty Lin row.",
    next: "The tail will be deleted with del rows[end:].",
    source: "_csv_converter.py · _trim_outer_blank_rows"
  },
  {
    kind: "5 · Output taking shape",
    title: "The middle blank has not moved",
    text: "The three deletions happen in one place. They remove the leading, after-header, and trailing runs—but never slice through row 4 between Ada and Lin.",
    value: `rows after trim

[
  ["name", "score"],
  ["Ada", "7"],
  [],
  ["Lin", "9"]
]`,
    decision: "Internal blank rows survive because neither boundary scan reaches them.",
    next: "CsvConverter.convert pads each row to the widest width and formats the table.",
    source: "_csv_converter.py · _trim_outer_blank_rows and CsvConverter.convert"
  },
  {
    kind: "6 · Returned result",
    title: "An empty record becomes an empty table row",
    text: "The first record supplies the header and separator. Every remaining record becomes one line, including the surviving empty list.",
    value: `| name | score |
| --- | --- |
| Ada | 7 |
|  |  |
| Lin | 9 |`,
    decision: "CsvConverter returns this string in DocumentConverterResult; the public convert_stream call returns that result.",
    next: "The trace is complete. Use the rule without re-reading the implementation.",
    source: "_csv_converter.py · CsvConverter.convert; _markitdown.py · MarkItDown.convert_stream"
  }
];

const rounds = [
  {
    label: "Happy path",
    title: "A fresh export",
    change: "This ordinary CSV has one blank after the header and one between data rows. Predict the number and position of blank table rows.",
    input: "team,score\n\nAda,7\n\nLin,9\n",
    choices: [
      {
        text: "| team | score |\n| --- | --- |\n| Ada | 7 |\n|  |  |\n| Lin | 9 |",
        clue: "The after-header blank is trimmed, but the blank between Ada and Lin is internal."
      },
      {
        text: "| team | score |\n| --- | --- |\n|  |  |\n| Ada | 7 |\n| Lin | 9 |",
        clue: "That would keep the blank immediately after the header. Step 3 showed the header scan removes it before reaching Ada."
      },
      {
        text: "| team | score |\n| --- | --- |\n| Ada | 7 |\n| Lin | 9 |",
        clue: "That removes every blank row. The trim only removes boundary and after-header runs; Ada's following blank is internal."
      }
    ],
    correct: 0,
    explanation: "The blank after the header touches the header, so it is removed. The blank between Ada and Lin touches neither scan boundary, so it becomes an empty Markdown row."
  },
  {
    label: "Edge case 1",
    title: "Move the blank to the edge",
    change: "Change one detail: put the blank after the last data row instead of between Ada and Lin. The trailing scan has already been taught in the walkthrough.",
    input: "team,score\nAda,7\nLin,9\n\n\n",
    choices: [
      {
        text: "| team | score |\n| --- | --- |\n| Ada | 7 |\n| Lin | 9 |\n|  |  |\n|  |  |",
        clue: "Those records are at the trailing edge, not between data rows. The end pointer moves left across them."
      },
      {
        text: "| team | score |\n| --- | --- |\n| Ada | 7 |\n| Lin | 9 |",
        clue: "The backward scan removes both final empty records before table formatting."
      },
      {
        text: "| team | score |\n| --- | --- |\n|  |  |\n| Ada | 7 |\n| Lin | 9 |",
        clue: "No blank follows the header in this input. The two blanks are after Lin, so the trailing scan owns them."
      }
    ],
    correct: 1,
    explanation: "Moving the blank rows to the tail changes which loop sees them. The backward loop advances end to the Lin row and deletes the whole trailing run."
  },
  {
    label: "Edge case 2",
    title: "When no header exists",
    change: "Now remove every field, leaving only blank records. The new condition to know: if start reaches len(rows), there is no nonblank header candidate.",
    input: "\n\n\n",
    choices: [
      {
        text: "|  |\n| --- |",
        clue: "Formatting needs rows[0] as a header, but the trim clears the row list when every record is blank."
      },
      {
        text: "|  |\n| --- |\n|  |\n|  |",
        clue: "Blank internal rows could survive only if a nonblank header establishes an interior. None exists here."
      },
      {
        text: "<empty result>",
        clue: "With no nonblank row, _trim_outer_blank_rows clears rows; CsvConverter then returns markdown = \"\"."
      }
    ],
    correct: 2,
    explanation: "The leading scan reaches the end without finding a header, calls rows.clear(), and returns. CsvConverter sees not rows and returns an empty Markdown string."
  }
];

let currentStep = 0;
let currentRound = 0;
let solved = false;

const traceCard = document.querySelector("#trace-card");
const stepCount = document.querySelector("#step-count");
const stepButtons = [...document.querySelectorAll("[data-step]")];
const previous = document.querySelector("#previous-step");
const next = document.querySelector("#next-step");
const challenge = document.querySelector("#challenge");
const progressLabel = document.querySelector("#progress-label");
const progressFill = document.querySelector("#progress-fill");

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function showStep(index) {
  currentStep = Math.max(0, Math.min(index, steps.length - 1));
  const step = steps[currentStep];
  stepButtons.forEach((button, buttonIndex) => {
    button.classList.toggle("active", buttonIndex === currentStep);
    button.setAttribute("aria-current", buttonIndex === currentStep ? "step" : "false");
  });
  stepCount.textContent = `Step ${currentStep + 1} of ${steps.length}`;
  traceCard.innerHTML = `
    <div class="trace-card-inner">
      <span class="step-kind">${escapeHtml(step.kind)}</span>
      <h3>${escapeHtml(step.title)}</h3>
      <p>${escapeHtml(step.text)}</p>
      <code class="value">${escapeHtml(step.value)}</code>
      <div class="decision"><strong>Decision</strong>${escapeHtml(step.decision)}</div>
      <p><strong>Where next:</strong> ${escapeHtml(step.next)}</p>
      <p class="source-line">${escapeHtml(step.source)}</p>
    </div>`;
  previous.disabled = currentStep === 0;
  next.disabled = currentStep === steps.length - 1;
}

stepButtons.forEach(button => button.addEventListener("click", () => showStep(Number(button.dataset.step))));
previous.addEventListener("click", () => { showStep(currentStep - 1); });
next.addEventListener("click", () => { showStep(currentStep + 1); });

function updateProgress() {
  progressLabel.textContent = `${currentRound} of ${rounds.length} discoveries`;
  progressFill.style.width = `${currentRound / rounds.length * 100}%`;
}

function showRound() {
  solved = false;
  const round = rounds[currentRound];
  challenge.innerHTML = `
    <div class="round">
      <p class="round-label">${currentRound + 1} of ${rounds.length} · ${escapeHtml(round.label)}</p>
      <h3>${escapeHtml(round.title)}</h3>
      <p class="round-intro">${escapeHtml(round.change)}</p>
      <pre class="input-block" aria-label="CSV input">${escapeHtml(round.input)}</pre>
      <fieldset>
        <legend>Choose the resulting Markdown</legend>
        <div class="answers">
          ${round.choices.map((choice, index) => `<button class="answer" type="button" data-answer="${index}">${escapeHtml(choice.text)}</button>`).join("")}
        </div>
      </fieldset>
      <div id="feedback" tabindex="-1"></div>
    </div>`;
  challenge.querySelectorAll("[data-answer]").forEach(button => {
    button.addEventListener("click", () => answer(Number(button.dataset.answer)));
  });
  challenge.querySelector(".answer").focus();
  updateProgress();
}

function answer(index) {
  if (solved) return;
  const round = rounds[currentRound];
  const choice = round.choices[index];
  const correct = index === round.correct;
  const buttons = [...challenge.querySelectorAll(".answer")];
  const feedback = challenge.querySelector("#feedback");

  buttons[index].classList.add(correct ? "correct" : "wrong");
  feedback.className = `feedback ${correct ? "" : "bad"}`;
  feedback.innerHTML = `
    <strong>${correct ? "Path discovered" : "Follow the nearby clue"}</strong>
    <p>${escapeHtml(choice.clue)}</p>
    <div class="feedback-actions"></div>`;
  const actions = feedback.querySelector(".feedback-actions");

  if (correct) {
    solved = true;
    buttons.forEach(button => { button.disabled = true; });
    const explanation = document.createElement("p");
    explanation.textContent = round.explanation;
    feedback.insertBefore(explanation, actions);
    const continueButton = document.createElement("button");
    continueButton.type = "button";
    continueButton.textContent = currentRound === rounds.length - 1 ? "Finish lesson →" : "Next round →";
    continueButton.addEventListener("click", advance);
    actions.append(continueButton);
  } else {
    buttons[index].disabled = true;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "retry";
    retry.textContent = "Try again — full credit";
    retry.addEventListener("click", () => {
      feedback.replaceChildren();
      feedback.className = "";
      buttons.find(button => !button.disabled)?.focus();
    });
    actions.append(retry);
  }
  feedback.focus();
}

function advance() {
  currentRound += 1;
  updateProgress();
  if (currentRound < rounds.length) {
    showRound();
  } else {
    showFinish();
  }
}

function showFinish() {
  progressLabel.textContent = `${rounds.length} of ${rounds.length} discoveries`;
  progressFill.style.width = "100%";
  challenge.innerHTML = `
    <div class="finish">
      <div class="seal" aria-hidden="true">3/3</div>
      <p class="round-label">Lesson complete</p>
      <h3>You can predict the blank-row boundary</h3>
      <p>You followed a CSV stream into <code>CsvConverter.convert</code>, stepped through <code>_trim_outer_blank_rows</code>, and predicted every neighboring case.</p>
      <div class="finish-rule"><strong>Remember:</strong> blank records at the beginning, immediately after the header, and at the end are removed. A blank record between data rows remains part of the table. All-blank input returns an empty string.</div>
      <div class="actions">
        <button class="replay" type="button">Replay the lesson</button>
        <a href="../../">Back to the catalog</a>
      </div>
    </div>`;
  challenge.querySelector(".replay").addEventListener("click", replay);
  challenge.querySelector(".replay").focus();
}

function replay() {
  currentStep = 0;
  currentRound = 0;
  showStep(0);
  showRound();
  document.querySelector(".walkthrough").scrollIntoView({ behavior: "smooth", block: "start" });
}

showStep(0);
showRound();
