import { route } from "./urls.js";

export type View = "book" | "cards";

export interface HandbookLocation {
  lesson: number;
  entryId: string;
  view: View;
}

export function buildHandbookUrl(location: HandbookLocation): string {
  const params = new URLSearchParams({
    lesson: String(location.lesson),
    entry: location.entryId,
    view: location.view,
  });
  return `${route("handbook/")}?${params.toString()}`;
}
