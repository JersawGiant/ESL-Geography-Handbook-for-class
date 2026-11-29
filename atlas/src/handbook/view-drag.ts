import type { View } from "../shared/handbook-url.js";

const THRESHOLD = 8;

interface Drag {
  id: number;
  x: number;
  y: number;
  origin: number;
  travel: number;
  intent: "pending" | "horizontal" | "vertical";
}

const clamp = (value: number): number => Math.max(0, Math.min(1, value));

export function bindViewDrag(track: HTMLElement, select: (view: View) => void): () => void {
  const thumb = track.querySelector<HTMLElement>("[data-viewswitch-thumb]");
  if (!thumb) throw new Error("The handbook view switch is missing its thumb.");

  let drag: Drag | undefined;
  let suppressPointerClick = false;

  function cancel(): void {
    if (!drag) return;
    const id = drag.id;
    suppressPointerClick = drag.intent !== "pending";
    drag = undefined;
    delete track.dataset.dragging;
    track.style.removeProperty("--drag-progress");
    if (track.hasPointerCapture(id)) track.releasePointerCapture(id);
  }

  track.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    suppressPointerClick = false;
    const trackBox = track.getBoundingClientRect();
    const thumbBox = thumb.getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(track).paddingLeft);
    const travel = trackBox.width - inset * 2 - thumbBox.width;
    if (travel <= 0) return;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      origin: clamp((thumbBox.left - trackBox.left - inset) / travel),
      travel,
      intent: "pending",
    };
  });

  window.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id || drag.intent === "vertical") return;
    const dx = event.clientX - drag.x;
    if (drag.intent === "pending") {
      const dy = Math.abs(event.clientY - drag.y);
      if (Math.max(Math.abs(dx), dy) < THRESHOLD) return;
      if (dy > Math.abs(dx)) {
        drag.intent = "vertical";
        return;
      }
      if (!event.buttons) {
        cancel();
        return;
      }
      drag.intent = "horizontal";
      track.setPointerCapture(event.pointerId);
      track.dataset.dragging = "true";
    }
    track.style.setProperty("--drag-progress", `${clamp(drag.origin + dx / drag.travel) * 100}%`);
  }, { passive: true });

  window.addEventListener("pointerup", (event) => {
    if (event.pointerId !== drag?.id) return;
    if (drag.intent === "horizontal") {
      const progress = drag.origin + (event.clientX - drag.x) / drag.travel;
      select(progress >= 0.5 ? "cards" : "book");
    }
    cancel();
  });
  window.addEventListener("pointercancel", (event) => {
    if (event.pointerId === drag?.id) cancel();
  });
  track.addEventListener("lostpointercapture", (event) => {
    // A touch starts with implicit capture on its label, then moves capture to
    // the track when the horizontal gesture wins.
    if (event.target === track && event.pointerId === drag?.id) cancel();
  });
  track.addEventListener("click", (event) => {
    if (!suppressPointerClick || event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    suppressPointerClick = false;
  }, true);

  return cancel;
}
