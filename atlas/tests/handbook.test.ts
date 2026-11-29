import { describe, expect, it, vi } from "vitest";
import { findEntries, getLesson } from "../src/shared/content.js";
import { writeLocation } from "../src/shared/handbook-url.js";
import {
  adjacentLessonLocation,
  changeReaderView,
  moveBookSpread,
  moveTerm,
  spreadForEntry,
  type ReaderLocation,
} from "../src/handbook/state.js";

const lesson18 = getLesson(18);
if (!lesson18) throw new Error("Expected Bài 18 in generated content.");

describe("handbook reader state", () => {
  it("advances a desktop spread by two entries and a single leaf by one", () => {
    const start: ReaderLocation = {
      lessonNumber: 18,
      entryId: lesson18.entries[0]?.id ?? "",
      view: "book",
    };

    const desktop = moveBookSpread(start, 1, 2);
    const single = moveBookSpread(start, 1, 1);

    expect(desktop.entryId).toBe(lesson18.entries[2]?.id);
    expect(single.entryId).toBe(lesson18.entries[1]?.id);
  });

  it("leaves the second leaf as plain paper on an odd final spread", () => {
    const lesson = getLesson(1);
    if (!lesson) throw new Error("Expected Bài 1 in generated content.");

    const lastEntry = lesson.entries.at(-1);
    if (!lastEntry) throw new Error("Expected Bài 1 to have entries.");
    const spread = spreadForEntry(lesson, lastEntry.id, 2);

    expect(spread.pages[0]?.id).toBe(lastEntry.id);
    expect(spread.pages[1]).toBeNull();
  });

  it("preserves the selected term when changing views", () => {
    const customs: ReaderLocation = { lessonNumber: 18, entryId: "l18-customs", view: "book" };

    expect(changeReaderView(customs, "cards")).toEqual({ ...customs, view: "cards" });
  });

  it("finds Customs in Bài 18 from an unaccented Vietnamese query", () => {
    const customs = findEntries("hai quan").find(({ entry }) => entry.term === "Customs");

    expect(customs?.lesson.number).toBe(18);
    expect(customs?.entry.id).toBe("l18-customs");
  });

  it("uses the actual neighboring lesson numbers when lessons are skipped", () => {
    const previous = adjacentLessonLocation(18, -1, "book");
    const next = adjacentLessonLocation(18, 1, "book");

    expect(previous?.lessonNumber).toBe(17);
    expect(next?.lessonNumber).toBe(20);
  });

  it("keeps spread paging and card paging bounded at the lesson ends", () => {
    const lastEntry = lesson18.entries.at(-1);
    if (!lastEntry) throw new Error("Expected Bài 18 to have entries.");
    const last: ReaderLocation = { lessonNumber: 18, entryId: lastEntry.id, view: "cards" };

    expect(moveTerm(last, 1)).toEqual(last);
    expect(moveBookSpread({ ...last, view: "book" }, 1, 2)).toEqual({ ...last, view: "book" });
  });

  it("writes routine navigation with replace and search selection with push", () => {
    const history = {
      pushState: vi.fn(),
      replaceState: vi.fn(),
    };
    vi.stubGlobal("window", { history });

    try {
      writeLocation({ lesson: 18, entryId: "l18-customs", view: "cards" }, "replace");
      writeLocation({ lesson: 18, entryId: "l18-economic-zone", view: "cards" }, "push");

      expect(history.replaceState).toHaveBeenCalledOnce();
      expect(history.replaceState).toHaveBeenCalledWith(null, "", "/handbook/?lesson=18&entry=l18-customs&view=cards");
      expect(history.pushState).toHaveBeenCalledOnce();
      expect(history.pushState).toHaveBeenCalledWith(null, "", "/handbook/?lesson=18&entry=l18-economic-zone&view=cards");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
