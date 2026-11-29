import bankData from "../data/quiz.json";
import waygroundData from "../data/wayground.json";
import { buildHandbookUrl } from "../shared/handbook-link.js";
import { mountShell } from "../shared/shell.js";
import { mountTerrain } from "../shared/terrain.js";
import { readSession, writeSession } from "../shared/storage.js";
import {
  advanceAttempt,
  commitAnswer,
  createAttempt,
  isValidAttempt,
  restoreAttempt,
  scoreAttempt,
  validateQuizBank,
  validateWayground,
  type AttemptState,
  type QuizQuestion,
} from "./state.js";

mountShell("challenge");
void mountTerrain();

const bank = validateQuizBank(bankData);
const questions = bank.questions;
const resources = validateWayground(waygroundData);
const storageKey = "attempt";
const storageVersion = 1;
const main = document.querySelector<HTMLElement>("[data-practice]");
const intro = document.querySelector<HTMLElement>("[data-practice-intro]");
const startButton = document.querySelector<HTMLButtonElement>("[data-start]");
const lede = intro?.querySelector<HTMLElement>(".practice__lede");
const note = intro?.querySelector<HTMLElement>(".practice__note");
const actions = intro?.querySelector<HTMLElement>(".practice__actions");
const waygroundEmpty = document.querySelector<HTMLElement>("[data-wayground-empty]");
const waygroundList = document.querySelector<HTMLUListElement>("[data-wayground-list]");
const announcement = document.querySelector<HTMLElement>("[data-practice-announcement]");

if (!main || !startButton || !waygroundList || !waygroundEmpty || !announcement) {
  throw new Error("The challenge page is missing a required practice element.");
}
const startControl = startButton;

const region = document.createElement("section");
region.className = "practice__experience";
region.dataset.practiceRegion = "";
region.setAttribute("aria-label", "Practice questions");
main.insertBefore(region, document.querySelector(".wayground"));

const saved = readSession(storageKey, storageVersion, (value): value is AttemptState =>
  isValidAttempt(value, bank),
);
let state = saved.value ? restoreAttempt(saved.value, bank) : createAttempt(bank.revision);

function persist(): void {
  writeSession(storageKey, storageVersion, state);
}

function setIntroVisibility(show: boolean): void {
  if (lede) lede.hidden = !show;
  if (note) note.hidden = !show;
  if (actions) actions.hidden = !show;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeButton(text: string, className: string, action: string): HTMLButtonElement {
  const button = make("button", className, text);
  button.type = "button";
  button.dataset.action = action;
  return button;
}

function renderQuestion(question: QuizQuestion): void {
  const answered = state.stage === "feedback";
  const selected = state.answers[question.id];
  const questionBlock = make("div", "practice__question");
  const progress = make("p", "practice__progress", `Question ${state.currentIndex + 1} of ${questions.length}`);
  const bar = make("span", "practice__progressbar");
  bar.setAttribute("aria-hidden", "true");
  const fill = make("span", "practice__progressbar-fill");
  fill.style.width = `${((state.currentIndex + 1) / questions.length) * 100}%`;
  bar.append(fill);
  const heading = make("h2", "practice__question-title", question.question);
  heading.id = "practice-question-heading";
  questionBlock.append(progress, bar, heading);

  const choices = make("div", "practice__choices");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-labelledby", heading.id);
  question.choices.forEach((choice, index) => {
    const button = makeButton("", "practice__answer", "answer");
    button.dataset.choice = String(index);
    const key = make("span", "practice__answer-key", String.fromCharCode(65 + index));
    key.setAttribute("aria-hidden", "true");
    const label = make("span", "practice__answer-label", choice);
    button.append(key, label);
    button.setAttribute("aria-pressed", String(answered && selected === index));
    button.disabled = answered;
    if (answered) {
      const isChosen = selected === index;
      const isCorrect = question.answer === index;
      if (isChosen || isCorrect) {
        button.classList.add(isCorrect ? "is-correct" : "is-incorrect");
        const status = make("span", "practice__answer-status");
        status.textContent = isChosen && isCorrect
          ? "✓ Your answer · correct"
          : isChosen
            ? "× Your answer · incorrect"
            : "✓ Correct answer";
        button.append(status);
      }
    }
    choices.append(button);
  });

  region.replaceChildren(questionBlock, choices);
  if (answered) {
    const feedback = make("p", "practice__feedback", question.explanation);
    feedback.dataset.feedback = "";
    const next = makeButton(state.currentIndex === questions.length - 1 ? "See results" : "Next question", "btn btn--primary practice__next", "next");
    region.append(feedback, next);
  }
}

function renderResults(): void {
  const score = scoreAttempt(state, bank);
  const result = make("div", "practice__results");
  const scoreWrap = make("div", "practice__score");
  scoreWrap.setAttribute("aria-hidden", "true");
  scoreWrap.append(
    make("span", "practice__score-numeral", String(score)),
    make("span", "practice__score-suffix", `/ ${questions.length}`),
  );
  const heading = make("h2", "practice__results-title", `${score} of ${questions.length} correct`);
  heading.tabIndex = -1;
  result.append(scoreWrap, heading);

  if (score === questions.length) {
    result.append(make("p", "practice__completion", "Perfect score. You know your geography vocabulary."));
  } else {
    const misses = make("div", "practice__misses");
    misses.append(make("h3", "practice__misses-title", "Review your answers"));
    questions.forEach((question, index) => {
      const selected = state.answers[question.id];
      if (selected === question.answer) return;
      const item = make("article", "practice__miss");
      item.append(make("h4", "practice__miss-question", `${index + 1}. ${question.question}`));
      item.append(make("p", "practice__miss-answer", `Your answer: ${question.choices[selected ?? -1] ?? "No answer recorded"}`));
      item.append(make("p", "practice__miss-answer", `Correct answer: ${question.choices[question.answer]}`));
      item.append(make("p", "practice__miss-explanation", question.explanation));
      const link = make("a", "practice__review", "Review this entry in the handbook");
      const lesson = Number(/^l(\d+)-/.exec(question.entryId)?.[1]);
      link.href = buildHandbookUrl({ lesson, entryId: question.entryId, view: "book" });
      item.append(link);
      misses.append(item);
    });
    result.append(misses);
  }

  result.append(makeButton("Practise again", "btn btn--primary practice__retake", "retake"));
  region.replaceChildren(result);
}

function render(focus?: "first-answer" | "next" | "retake" | "results"): void {
  const isIntro = state.stage === "intro";
  setIntroVisibility(isIntro);
  startControl.hidden = !isIntro;
  region.hidden = isIntro;
  region.replaceChildren();

  if (!isIntro && state.stage !== "results") {
    const question = questions[state.currentIndex];
    if (question) renderQuestion(question);
  } else if (state.stage === "results") {
    renderResults();
  }

  if (focus === "first-answer") region.querySelector<HTMLButtonElement>("[data-choice]")?.focus();
  if (focus === "next") region.querySelector<HTMLButtonElement>("[data-action='next']")?.focus();
  if (focus === "retake") region.querySelector<HTMLButtonElement>("[data-action='retake']")?.focus();
  if (focus === "results") region.querySelector<HTMLElement>(".practice__results-title")?.focus();
}

startControl.addEventListener("click", () => {
  state = { ...createAttempt(bank.revision), stage: "question" };
  persist();
  render("first-answer");
});

region.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLButtonElement>("button[data-action]");
  if (!button || button.disabled) return;
  if (button.dataset.action === "answer") {
    const selected = Number(button.dataset.choice);
    const next = commitAnswer(state, bank, selected);
    if (next === state) return;
    state = next;
    persist();
    render("next");
    const question = questions[state.currentIndex];
    if (question) {
      const outcome = selected === question.answer ? "Correct." : "Incorrect.";
      announcement.textContent = `${outcome} ${question.explanation}`;
    }
  } else if (button.dataset.action === "next") {
    announcement.textContent = "";
    state = advanceAttempt(state, bank);
    persist();
    render(state.stage === "question" ? "first-answer" : state.stage === "results" ? "results" : undefined);
  } else if (button.dataset.action === "retake") {
    state = { ...createAttempt(bank.revision), stage: "question" };
    persist();
    render("first-answer");
  }
});

for (const resource of resources) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = resource.url;
  link.textContent = resource.title;
  item.append(link);
  waygroundList.append(item);
}
if (resources.length > 0) {
  waygroundEmpty.hidden = true;
  waygroundList.hidden = false;
} else {
  document.querySelector(".wayground")?.setAttribute("hidden", "");
}

render();
