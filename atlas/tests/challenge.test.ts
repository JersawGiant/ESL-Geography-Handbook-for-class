import { afterAll, describe, expect, it, vi } from "vitest";
import { advanceAttempt, commitAnswer, createAttempt, restoreAttempt, scoreAttempt, validateQuizBank, validateWayground, type AttemptState, type QuizBank } from "../src/challenge/state.js";
import bankData from "../src/data/quiz.json";

vi.stubGlobal("document", { documentElement: { dataset: { root: "/" } } } as unknown as Document);
const { buildHandbookUrl } = await import("../src/shared/handbook-link.js");
afterAll(() => vi.unstubAllGlobals());

const bank: QuizBank = validateQuizBank(bankData);

function answerAttempt(choices: number[]): AttemptState {
  let state: AttemptState = { ...createAttempt(bank.revision), stage: "question" };
  for (const choice of choices) {
    state = commitAnswer(state, bank, choice);
    state = advanceAttempt(state, bank);
  }
  return state;
}

describe("challenge attempt state", () => {
  it("scores an attempt with zero correct answers", () => {
    const choices = bank.questions.map(({ answer }) => (answer + 1) % 4);

    const state = answerAttempt(choices);

    expect(state.stage).toBe("results");
    expect(scoreAttempt(state, bank)).toBe(0);
  });

  it("scores an attempt with all 20 answers correct", () => {
    const state = answerAttempt(bank.questions.map(({ answer }) => answer));

    expect(scoreAttempt(state, bank)).toBe(20);
  });

  it("derives a mixed score from committed answers", () => {
    const choices = bank.questions.map(({ answer }, index) => index % 2 === 0 ? answer : (answer + 1) % 4);
    const state = answerAttempt(choices);

    expect(scoreAttempt(state, bank)).toBe(10);
  });

  it("does not commit the same question more than once", () => {
    const started = { ...createAttempt(bank.revision), stage: "question" as const };
    const once = commitAnswer(started, bank, 0);
    const repeated = commitAnswer(once, bank, 1);

    expect(once.answers[bank.questions[0]?.id ?? ""]).toBe(0);
    expect(repeated).toBe(once);
    expect(scoreAttempt(repeated, bank)).toBe(bank.questions[0]?.answer === 0 ? 1 : 0);
  });

  it("starts a fresh attempt when the saved bank revision differs", () => {
    const saved = { ...createAttempt(bank.revision - 1), stage: "question" as const };

    expect(restoreAttempt(saved, bank)).toEqual(createAttempt(bank.revision));
  });

  it("builds a Book-view review deep link for the missed entry", () => {
    const url = buildHandbookUrl({ lesson: 18, entryId: "l18-customs", view: "book" });

    expect(url).toBe("/handbook/?lesson=18&entry=l18-customs&view=book");
  });

  it("ignores a stored score and counts only committed answers", () => {
    const partial = commitAnswer({ ...createAttempt(bank.revision), stage: "question" as const }, bank, bank.questions[0]?.answer ?? 0);
    const forged = { ...partial, score: 20 };

    expect(scoreAttempt(forged, bank)).toBe(1);
  });

  it("accepts only absolute HTTPS Wayground links", () => {
    const resources = validateWayground([
      { title: "Practice set", url: "https://example.org/quiz" },
      { title: "Insecure", url: "http://example.org/quiz" },
      { title: "Malformed", url: "not a URL" },
    ]);

    expect(resources).toEqual([{ title: "Practice set", url: "https://example.org/quiz" }]);
  });
});
