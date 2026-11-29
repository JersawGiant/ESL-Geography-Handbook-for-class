import {
  getLesson,
  nextLessonNumber,
  previousLessonNumber,
  type Entry,
  type Lesson,
} from "../shared/content.js";
import type { HandbookLocation, View } from "../shared/handbook-url.js";

export interface ReaderLocation {
  lessonNumber: number;
  entryId: string;
  view: View;
}

export interface Spread {
  startIndex: number;
  activePage: number;
  pages: Array<Entry | null>;
}

export function fromHandbookLocation(location: HandbookLocation): ReaderLocation {
  return { lessonNumber: location.lesson, entryId: location.entryId, view: location.view };
}

export function toHandbookLocation(location: ReaderLocation): HandbookLocation {
  return { lesson: location.lessonNumber, entryId: location.entryId, view: location.view };
}

export function changeReaderView(location: ReaderLocation, view: View): ReaderLocation {
  return { ...location, view };
}

export function spreadForEntry(lesson: Lesson, entryId: string, pageCount: 1 | 2): Spread {
  const activeIndex = Math.max(0, lesson.entries.findIndex((entry) => entry.id === entryId));
  const startIndex = pageCount === 2 ? Math.floor(activeIndex / 2) * 2 : activeIndex;
  const pages = Array.from({ length: pageCount }, (_, page) => lesson.entries[startIndex + page] ?? null);
  return { startIndex, activePage: activeIndex - startIndex, pages };
}

export function moveBookSpread(
  location: ReaderLocation,
  direction: -1 | 1,
  pageCount: 1 | 2,
): ReaderLocation {
  const lesson = getLesson(location.lessonNumber);
  if (!lesson) return location;

  const spread = spreadForEntry(lesson, location.entryId, pageCount);
  const targetIndex = spread.startIndex + direction * pageCount;
  const target = lesson.entries[targetIndex];
  return target ? { ...location, entryId: target.id } : location;
}

export function moveTerm(location: ReaderLocation, direction: -1 | 1): ReaderLocation {
  const lesson = getLesson(location.lessonNumber);
  if (!lesson) return location;

  const currentIndex = lesson.entries.findIndex((entry) => entry.id === location.entryId);
  const target = lesson.entries[currentIndex + direction];
  return target ? { ...location, entryId: target.id } : location;
}

export function adjacentLessonLocation(
  lessonNumber: number,
  direction: -1 | 1,
  view: View,
): ReaderLocation | undefined {
  const targetNumber = direction === 1
    ? nextLessonNumber(lessonNumber)
    : previousLessonNumber(lessonNumber);
  const targetLesson = targetNumber === undefined ? undefined : getLesson(targetNumber);
  const firstEntry = targetLesson?.entries[0];
  return targetLesson && firstEntry
    ? { lessonNumber: targetLesson.number, entryId: firstEntry.id, view }
    : undefined;
}
