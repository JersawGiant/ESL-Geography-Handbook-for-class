import { el, prefersReducedMotion } from "../shared/dom.js";

const DURATION = 320;
const TIMING: KeyframeAnimationOptions = {
  duration: DURATION,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
  fill: "both",
};

function position(element: HTMLElement, rect: DOMRect): void {
  Object.assign(element.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
}

function drift(from: DOMRect, to: DOMRect): string {
  return `translate(${to.left - from.left}px, ${to.top - from.top}px)`;
}

export function createViewMotion(stage: HTMLElement): {
  change: (render: () => void) => void;
  cancel: () => void;
} {
  let flight: {
    word: HTMLElement;
    paper: HTMLElement;
    target: HTMLElement;
    overlay: HTMLElement;
    animations: Animation[];
  } | null = null;

  function cancel(): void {
    if (!flight) return;
    const previous = flight;
    flight = null;
    for (const animation of previous.animations) animation.cancel();
    previous.overlay.remove();
    previous.target.classList.remove("reader__paper--arriving");
  }

  function change(render: () => void): void {
    const source = stage.querySelector<HTMLElement>(".leaf--active, .flashcard");
    const sourceWord = flight?.word ?? source?.querySelector<HTMLElement>("[data-term-anchor]");
    if (!source || !sourceWord || prefersReducedMotion() || !sourceWord.animate) {
      cancel();
      render();
      return;
    }

    const wordOrigin = sourceWord.getBoundingClientRect();
    const paperOrigin = (flight?.paper ?? source).getBoundingClientRect();
    if (wordOrigin.bottom <= 0 || wordOrigin.top >= window.innerHeight || !wordOrigin.width) {
      cancel();
      render();
      return;
    }

    const word = el("h2", "reader__term-flight", sourceWord.textContent ?? "");
    const overlay = el("div", "reader__flight");
    overlay.setAttribute("aria-hidden", "true");
    overlay.inert = true;
    const inactive = flight ? null : stage.querySelector<HTMLElement>(".leaf:not(.leaf--active)");
    const departingLeaf = inactive?.cloneNode(true) as HTMLElement | undefined;
    if (departingLeaf && inactive) {
      departingLeaf.classList.add("reader__inactive-flight");
      position(departingLeaf, inactive.getBoundingClientRect());
      overlay.append(departingLeaf);
    }
    cancel();
    render();

    const target = stage.querySelector<HTMLElement>(".leaf--active, .flashcard");
    const targetWord = target?.querySelector<HTMLElement>("[data-term-anchor]");
    if (!target || !targetWord) return;
    const wordDestination = targetWord.getBoundingClientRect();
    const paperDestination = target.getBoundingClientRect();
    if (!paperOrigin.width || !paperOrigin.height || !wordDestination.width) return;

    const paper = el("div", "reader__paper-flight");
    position(paper, paperOrigin);
    position(word, wordOrigin);
    overlay.append(paper, word);
    document.body.append(overlay);
    target.classList.add("reader__paper--arriving");

    const paperScale = `scale(${paperDestination.width / paperOrigin.width}, ${paperDestination.height / paperOrigin.height})`;
    const wordTravel = drift(wordOrigin, wordDestination);
    const animations = [
      paper.animate([
        { transform: "translate(0, 0) scale(1)" },
        { transform: `${drift(paperOrigin, paperDestination)} ${paperScale}` },
      ], TIMING),
      word.animate([
        { transform: "translate(0, 0)", opacity: 1 },
        { transform: wordTravel, opacity: 1, offset: 0.81 },
        { transform: wordTravel, opacity: 0 },
      ], TIMING),
      targetWord.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 96, delay: DURATION - 96, fill: "both",
      }),
    ];

    for (const detail of target.children) {
      if (detail !== targetWord) {
        animations.push(detail.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 170, delay: DURATION - 170, fill: "both",
        }));
      }
    }
    if (departingLeaf) animations.push(departingLeaf.animate(
      [{ opacity: 1 }, { opacity: 0 }], { duration: 105, fill: "both" },
    ));
    const incomingLeaf = stage.querySelector<HTMLElement>(".leaf:not(.leaf--active)");
    if (incomingLeaf) animations.push(incomingLeaf.animate(
      [{ opacity: 0 }, { opacity: 1 }], { duration: 175, delay: 145, fill: "both" },
    ));

    const current = { word, paper, target, overlay, animations };
    flight = current;
    animations[0]!.onfinish = () => {
      if (flight === current) cancel();
    };
  }

  return { change, cancel };
}
