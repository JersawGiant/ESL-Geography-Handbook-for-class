import { describe, expect, it } from "vitest";
import { getLesson } from "../src/shared/content.js";
import { changeReaderView, moveBookSpread, moveTerm, spreadForEntry, type ReaderLocation } from "../src/handbook/state.js";

describe("handbook reader position", () => {
  it("preserves the second leaf across view changes and one-leaf reflow", () => {
    const lesson = getLesson(18)!;
    const location: ReaderLocation = { lessonNumber: 18, entryId: "l18-customs", view: "book" };

    const book = changeReaderView(changeReaderView(location, "cards"), "book");
    const desktop = spreadForEntry(lesson, book.entryId, 2);
    const phone = spreadForEntry(lesson, book.entryId, 1);

    expect(book).toEqual(location);
    expect(desktop.pages[desktop.activePage]?.id).toBe("l18-customs");
    expect(phone.pages[phone.activePage]?.id).toBe("l18-customs");
  });

  it("returns to the spread containing the card reached by advancing", () => {
    const lesson = getLesson(18)!;
    const customs: ReaderLocation = { lessonNumber: 18, entryId: "l18-customs", view: "cards" };

    const book = changeReaderView(moveTerm(customs, 1), "book");
    const spread = spreadForEntry(lesson, book.entryId, 2);

    expect(spread.pages[spread.activePage]?.id).toBe("l18-economic-zone");
  });

  it("keeps the odd final entry on the left and prevents overflow past it", () => {
    const lesson = getLesson(1)!;
    const entry = lesson.entries.at(-1)!;
    const location: ReaderLocation = { lessonNumber: 1, entryId: entry.id, view: "book" };

    const spread = spreadForEntry(lesson, entry.id, 2);
    const next = moveBookSpread(location, 1, 2);

    expect(spread.pages).toEqual([entry, null]);
    expect(next).toEqual(location);
  });
});
