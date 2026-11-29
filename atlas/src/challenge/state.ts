export interface QuizQuestion {
  id: string;
  entryId: string;
  question: string;
  choices: string[];
  answer: number;
  explanation: string;
}

export interface QuizBank {
  revision: number;
  questions: QuizQuestion[];
}

export type AttemptStage = "intro" | "question" | "feedback" | "results";

export interface AttemptState {
  bankRevision: number;
  answers: Record<string, number>;
  currentIndex: number;
  stage: AttemptStage;
}

export interface WaygroundItem {
  title: string;
  url: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateQuizBank(value: unknown): QuizBank {
  if (!isRecord(value) || !Number.isSafeInteger(value.revision) || (value.revision as number) < 1 || !Array.isArray(value.questions)) {
    throw new Error("The practice question bank has an invalid shape.");
  }
  if (value.questions.length !== 20) {
    throw new Error("The practice question bank must contain exactly 20 questions.");
  }

  const ids = new Set<string>();
  const questions = value.questions.map((candidate, index): QuizQuestion => {
    if (!isRecord(candidate)) throw new Error(`Practice question ${index + 1} is not an object.`);
    const { id, entryId, question, choices, answer, explanation } = candidate;
    if (
      !isNonEmptyString(id) || ids.has(id) ||
      !isNonEmptyString(entryId) || !/^l[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entryId) ||
      !isNonEmptyString(question) || !isNonEmptyString(explanation) ||
      !Array.isArray(choices) || choices.length !== 4 || !choices.every(isNonEmptyString) ||
      new Set(choices).size !== choices.length ||
      !Number.isInteger(answer) || (answer as number) < 0 || (answer as number) > 3
    ) {
      throw new Error(`Practice question ${index + 1} has an invalid shape.`);
    }
    ids.add(id);
    return { id, entryId, question, choices, answer: answer as number, explanation };
  });

  return { revision: value.revision as number, questions };
}

export function validateWayground(value: unknown): WaygroundItem[] {
  if (!Array.isArray(value)) return [];
  const valid: WaygroundItem[] = [];
  for (const candidate of value) {
    if (
      !isRecord(candidate) || !isNonEmptyString(candidate.title) || !isNonEmptyString(candidate.url) ||
      candidate.url !== candidate.url.trim() || !candidate.url.toLowerCase().startsWith("https://")
    ) continue;
    try {
      const url = new URL(candidate.url);
      if (url.protocol !== "https:" || url.username !== "" || url.password !== "") continue;
      valid.push({ title: candidate.title.trim(), url: url.href });
    } catch {
      // Invalid resource entries are rejected at the data boundary.
    }
  }
  return valid;
}

export function createAttempt(bankRevision: number): AttemptState {
  return { bankRevision, answers: {}, currentIndex: 0, stage: "intro" };
}

export function isValidAttempt(value: unknown, bank: QuizBank): value is AttemptState {
  if (!isRecord(value) || value.bankRevision !== bank.revision) return false;
  if (!Number.isInteger(value.currentIndex) || !isRecord(value.answers)) return false;
  const index = value.currentIndex as number;
  if (index < 0 || index >= bank.questions.length) return false;
  if (value.stage !== "intro" && value.stage !== "question" && value.stage !== "feedback" && value.stage !== "results") return false;

  const answerIds = Object.keys(value.answers);
  if (answerIds.length > bank.questions.length) return false;
  const committedIds = new Set(bank.questions.slice(0, answerIds.length).map(({ id }) => id));
  if (answerIds.some((id) => !committedIds.has(id))) return false;
  for (const question of bank.questions.slice(0, answerIds.length)) {
    const selected = value.answers[question.id];
    if (!Number.isInteger(selected) || (selected as number) < 0 || (selected as number) > 3) return false;
  }

  switch (value.stage) {
    case "intro":
      return index === 0 && answerIds.length === 0;
    case "question":
      return answerIds.length === index;
    case "feedback":
      return answerIds.length === index + 1;
    case "results":
      return index === bank.questions.length - 1 && answerIds.length === bank.questions.length;
  }
}

export function restoreAttempt(value: unknown, bank: QuizBank): AttemptState {
  return isValidAttempt(value, bank)
    ? { ...value, answers: { ...value.answers } }
    : createAttempt(bank.revision);
}

export function commitAnswer(state: AttemptState, bank: QuizBank, selectedIndex: number): AttemptState {
  if (state.stage !== "question" || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) return state;
  const question = bank.questions[state.currentIndex];
  if (!question || Object.hasOwn(state.answers, question.id)) return state;
  return {
    ...state,
    answers: { ...state.answers, [question.id]: selectedIndex },
    stage: "feedback",
  };
}

export function advanceAttempt(state: AttemptState, bank: QuizBank): AttemptState {
  if (state.stage !== "feedback") return state;
  if (state.currentIndex === bank.questions.length - 1) return { ...state, stage: "results" };
  return { ...state, currentIndex: state.currentIndex + 1, stage: "question" };
}

export function scoreAttempt(state: AttemptState, bank: QuizBank): number {
  return bank.questions.reduce((score, question) =>
    score + (state.answers[question.id] === question.answer ? 1 : 0), 0);
}
