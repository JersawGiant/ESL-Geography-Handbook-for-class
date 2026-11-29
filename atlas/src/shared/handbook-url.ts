import { getEntry, getLesson, lessons, type Lesson } from "./content.js";
import { buildHandbookUrl, type HandbookLocation, type View } from "./handbook-link.js";

export { buildHandbookUrl, type HandbookLocation, type View } from "./handbook-link.js";

const SAVED_POSITION_KEY = "a9k56:reading-position:v1";

export function isView(value: string | null): value is View {
  return value === "book" || value === "cards";
}

function firstEntryLocation(lesson: Lesson, view: View): HandbookLocation {
  const entry = lesson.entries[0];
  if (!entry) throw new Error(`Bài ${lesson.number} has no entries.`);
  return { lesson: lesson.number, entryId: entry.id, view };
}

function queryParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
}

function explicitLocation(search: string): HandbookLocation | undefined {
  const params = queryParams(search);
  const lessonParameter = params.get("lesson");
  const entryParameter = params.get("entry");
  const view: View = isView(params.get("view")) ? params.get("view") as View : "book";
  const parsedNumber = lessonParameter && /^\d+$/.test(lessonParameter) ? Number(lessonParameter) : NaN;
  const suppliedLesson = Number.isSafeInteger(parsedNumber) ? getLesson(parsedNumber) : undefined;

  if (suppliedLesson) {
    const entry = entryParameter ? getEntry(entryParameter) : undefined;
    return entry?.lesson.number === suppliedLesson.number
      ? { lesson: suppliedLesson.number, entryId: entry.entry.id, view }
      : firstEntryLocation(suppliedLesson, view);
  }

  if (entryParameter) {
    const entry = getEntry(entryParameter);
    if (entry) return { lesson: entry.lesson.number, entryId: entry.entry.id, view };
  }
  return undefined;
}

function savedLocation(): HandbookLocation | undefined {
  try {
    const saved = window.localStorage.getItem(SAVED_POSITION_KEY);
    if (saved === null) return undefined;
    const value: unknown = JSON.parse(saved);
    if (typeof value !== "object" || value === null) return undefined;

    const candidate = value as { lesson?: unknown; entryId?: unknown; view?: unknown };
    if (!Number.isSafeInteger(candidate.lesson) || typeof candidate.entryId !== "string") return undefined;
    const lesson = getLesson(candidate.lesson as number);
    if (!lesson) return undefined;
    const view: View = isView(typeof candidate.view === "string" ? candidate.view : null) ? candidate.view as View : "book";
    const entry = getEntry(candidate.entryId);
    return entry?.lesson.number === lesson.number
      ? { lesson: lesson.number, entryId: entry.entry.id, view }
      : firstEntryLocation(lesson, view);
  } catch {
    return undefined;
  }
}

function fallbackLocation(fallbackLesson = 1): HandbookLocation {
  const lesson = getLesson(fallbackLesson) ?? lessons[0];
  if (!lesson) throw new Error("No handbook lessons are available.");
  return firstEntryLocation(lesson, "book");
}

export function parseHandbookLocation(search: string, fallbackLesson = 1): HandbookLocation {
  return explicitLocation(search) ?? fallbackLocation(fallbackLesson);
}

export function readLocation(): HandbookLocation {
  return explicitLocation(window.location.search) ?? savedLocation() ?? fallbackLocation();
}

export function writeLocation(location: HandbookLocation, mode: "push" | "replace"): void {
  const url = buildHandbookUrl(location);
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}
