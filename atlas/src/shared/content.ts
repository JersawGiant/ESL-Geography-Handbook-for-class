import lessonsJson from "../data/generated/lessons.json";

export interface Entry {
  id: string;
  term: string;
  ipa: string;
  partOfSpeech: string;
  definitionEn: string;
  meaningVi: string;
  exampleEn: string;
  exampleVi: string;
}

export interface Lesson {
  number: number;
  titleEn: string;
  titleVi: string;
  starred: boolean;
  entries: Entry[];
}

export interface LessonSummary {
  number: number;
  titleEn: string;
  titleVi: string;
  starred: boolean;
  entryCount: number;
}

const entryFields: Array<keyof Entry> = [
  "id",
  "term",
  "ipa",
  "partOfSpeech",
  "definitionEn",
  "meaningVi",
  "exampleEn",
  "exampleVi",
];

function requireLessons(value: unknown): Lesson[] {
  if (!Array.isArray(value)) throw new Error("Generated lessons must be an array.");

  for (const [lessonIndex, lesson] of value.entries()) {
    if (
      typeof lesson !== "object" || lesson === null ||
      !Number.isInteger(lesson.number) ||
      typeof lesson.titleEn !== "string" || lesson.titleEn.trim() === "" ||
      typeof lesson.titleVi !== "string" || lesson.titleVi.trim() === "" ||
      typeof lesson.starred !== "boolean" ||
      !Array.isArray(lesson.entries) || lesson.entries.length === 0
    ) {
      throw new Error(`Generated lesson at index ${lessonIndex} has an invalid shape.`);
    }

    for (const [entryIndex, entry] of lesson.entries.entries()) {
      if (typeof entry !== "object" || entry === null || entryFields.some((field) =>
        typeof entry[field] !== "string" || entry[field].trim() === ""
      )) {
        throw new Error(`Generated entry ${entryIndex} in Bài ${lesson.number} has an invalid shape.`);
      }
    }
  }

  return value as Lesson[];
}

export const lessons: Lesson[] = requireLessons(lessonsJson);
export const lessonIndex: LessonSummary[] = lessons.map(({ number, titleEn, titleVi, starred, entries }) => ({
  number,
  titleEn,
  titleVi,
  starred,
  entryCount: entries.length,
}));

const lessonsByNumber = new Map(lessons.map((lesson) => [lesson.number, lesson]));
const entriesById = new Map<string, { lesson: Lesson; entry: Entry }>();
for (const lesson of lessons) {
  for (const entry of lesson.entries) entriesById.set(entry.id, { lesson, entry });
}

export function getLesson(number: number): Lesson | undefined {
  return lessonsByNumber.get(number);
}

export function getEntry(id: string): { lesson: Lesson; entry: Entry } | undefined {
  return entriesById.get(id);
}

export function nextLessonNumber(number: number): number | undefined {
  const index = lessons.findIndex((lesson) => lesson.number === number);
  return index >= 0 ? lessons[index + 1]?.number : undefined;
}

export function previousLessonNumber(number: number): number | undefined {
  const index = lessons.findIndex((lesson) => lesson.number === number);
  return index > 0 ? lessons[index - 1]?.number : undefined;
}

export function foldText(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("đ", "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(term: string): string {
  return term
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("đ", "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function entryIdFor(lessonNumber: number, term: string): string {
  return `l${lessonNumber}-${slugify(term)}`;
}

export function findEntries(query: string): Array<{ lesson: Lesson; entry: Entry }> {
  const foldedQuery = foldText(query);
  if (!foldedQuery) return [];

  const matches: Array<{ lesson: Lesson; entry: Entry; rank: number; lessonOrder: number; entryOrder: number }> = [];
  lessons.forEach((lesson, lessonOrder) => {
    lesson.entries.forEach((entry, entryOrder) => {
      const headword = foldText(entry.term);
      const meaning = foldText(entry.meaningVi);
      let rank: number | undefined;
      if (headword === foldedQuery) rank = 0;
      else if (headword.startsWith(foldedQuery)) rank = 1;
      else if (headword.includes(foldedQuery) || meaning.includes(foldedQuery)) rank = 2;
      if (rank !== undefined) matches.push({ lesson, entry, rank, lessonOrder, entryOrder });
    });
  });

  matches.sort((left, right) => left.rank - right.rank || left.lessonOrder - right.lessonOrder || left.entryOrder - right.entryOrder);
  return matches.map(({ lesson, entry }) => ({ lesson, entry }));
}
