import { asset } from "../shared/urls.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const TAP_SLOP = 10;
const POINT_COUNT = 22;
const WAKE_COUNT = 6;
const WAKE_LIFETIME = 970;

interface Point {
  x: number;
  y: number;
}

interface MapFrame {
  id: string;
  label: string;
  width: number;
  height: number;
  svg: string;
  image: string;
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

function toPath(points: DOMPoint[]): string {
  const format = (point: Point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return "";
  return `M ${format(midpoint(last, first))} ${points.map((point, index) =>
    `Q ${format(point)} ${format(midpoint(point, points[index + 1] ?? first))}`,
  ).join(" ")} Z`;
}

function aperturePath(matrix: DOMMatrix, lead: Point, trail: Point, radius: number): string {
  const dx = trail.x - lead.x;
  const dy = trail.y - lead.y;
  const direction = Math.atan2(dy, dx);
  const stretch = Math.min(radius * .72, Math.hypot(dx, dy) * .64);
  const points = Array.from({ length: POINT_COUNT }, (_, index) => {
    const angle = index * 2 * Math.PI / POINT_COUNT;
    const lobe = Math.max(0, Math.cos(angle - direction));
    const wave = Math.sin(angle * 3 + direction) * .105 + Math.cos(angle * 5 - direction) * .044;
    const distance = radius * (1 + wave) + lobe * lobe * stretch;
    return new DOMPoint(
      lead.x + Math.cos(angle) * distance,
      lead.y + Math.sin(angle) * distance,
    ).matrixTransform(matrix);
  });
  return toPath(points);
}

async function fetchLocal(file: string): Promise<Response> {
  const response = await fetch(asset(`map/${file}`));
  if (!response.ok) throw new Error(`Map asset unavailable: ${file}`);
  return response;
}

async function decodeRaster(frame: MapFrame): Promise<string> {
  const url = asset(`map/${frame.image}`);
  const raster = new Image();
  raster.src = url;
  await raster.decode();
  if (raster.naturalWidth !== frame.width || raster.naturalHeight !== frame.height) {
    throw new Error(`Unexpected raster dimensions: ${frame.image}`);
  }
  return url;
}

async function prepareFrame(frame: MapFrame): Promise<RevealFrame> {
  const [geometry, rasterUrl] = await Promise.all([fetchLocal(frame.svg), decodeRaster(frame)]);
  const markup = new DOMParser().parseFromString(await geometry.text(), "image/svg+xml");
  const viewBox = `0 0 ${frame.width} ${frame.height}`;
  const land = markup.querySelector("path#land")?.getAttribute("d");
  const borders = markup.querySelector("path#province-lines")?.getAttribute("d");
  if (!land || borders == null || markup.documentElement.getAttribute("viewBox") !== viewBox) {
    throw new Error(`Unexpected SVG geometry: ${frame.svg}`);
  }

  const key = `map-${frame.id}`;
  const svg = svgElement("svg", {
    viewBox, width: frame.width, height: frame.height, role: "img", "aria-label": frame.label,
  });
  const defs = svgElement("defs", {});
  const silhouette = svgElement("path", {
    id: `${key}-land`, d: land, "fill-rule": "evenodd", "clip-rule": "evenodd",
  });
  const clip = svgElement("clipPath", {
    id: `${key}-clip`, clipPathUnits: "userSpaceOnUse",
  });
  clip.append(svgElement("use", { href: `#${key}-land` }));
  const maskId = `${key}-mask`;
  const mask = svgElement("mask", {
    id: maskId, maskUnits: "userSpaceOnUse", maskContentUnits: "userSpaceOnUse",
    x: 0, y: 0, width: frame.width, height: frame.height,
  });
  const aperture = svgElement("path", { fill: "#000" });
  const roamingAperture = svgElement("path", {
    fill: "#000", opacity: .82, "data-roaming-aperture": "",
  });
  const wake = Array.from({ length: WAKE_COUNT }, () =>
    svgElement("path", { fill: "#000" }));
  mask.append(svgElement("rect", { width: frame.width, height: frame.height, fill: "#fff" }), roamingAperture, ...wake, aperture);

  defs.append(silhouette, clip, mask);

  const landFill = svgElement("use", { href: `#${key}-land`, fill: "var(--land)" });
  const relief = svgElement("image", {
    href: frame.id === "vietnam-mainland" ? asset("map/vietnam-relief.webp") : rasterUrl, width: frame.width, height: frame.height,
    "clip-path": `url(#${key}-clip)`, class: frame.id === "vietnam-mainland" ? "atlas-map__relief" : "atlas-map__inset-tone",
  });
  const provinceLines = svgElement("path", {
    d: borders, fill: "none", stroke: "var(--province-line)", "stroke-width": 2,
    "stroke-linecap": "round", "stroke-linejoin": "round",
    pathLength: 1, "data-province-lines": "",
  });
  const color = svgElement("image", {
    href: rasterUrl, x: 0, y: 0, width: frame.width, height: frame.height,
    "clip-path": `url(#${key}-clip)`,
  });
  const paper = svgElement("g", { mask: `url(#${maskId})` });
  paper.append(landFill, relief, provinceLines);
  svg.append(defs, color, paper);
  return new RevealFrame(svg, aperture, roamingAperture, wake, paper);
}

class RevealFrame {

  private hovering = false;
  private pointer: Point | null = null;
  private touchAnchor: DOMPoint | null = null;
  private center: Point | null = null;
  private trail: Point | null = null;
  private radius = 0;
  private samples: { point: Point; start: number; anchor?: DOMPoint }[] = [];
  private lastSample: Point | null = null;
  private roamingPoint: Point | null = null;

  constructor(
    readonly svg: SVGSVGElement,
    private readonly aperture: SVGPathElement,
    private readonly roamingAperture: SVGPathElement,
    private readonly wake: SVGPathElement[],
    private readonly paper: SVGGElement,
  ) {}

  hover(point: Point): void {
    this.touchAnchor = null;
    const previous = this.lastSample;
    if (!this.hovering || !previous) this.lastSample = point;
    else if (Math.hypot(point.x - previous.x, point.y - previous.y) >= 28) {
      this.samples.unshift({ point: previous, start: performance.now() });
      this.samples.length = Math.min(this.samples.length, WAKE_COUNT);
      this.lastSample = point;
    }
    this.hovering = true;
    this.pointer = point;
  }

  leave(): void {
    this.hovering = false;
  }

  contains(point: Point, buffer: number): boolean {
    const box = this.svg.getBoundingClientRect();
    return point.x >= box.left - buffer && point.x <= box.right + buffer
      && point.y >= box.top - buffer && point.y <= box.bottom + buffer;
  }

  showRoaming(point: Point | null): void {
    const radius = Math.min(91, Math.max(66, window.innerWidth * .066));
    const matrix = point && this.contains(point, radius) ? this.svg.getScreenCTM() : null;
    if (!matrix || !point) {
      if (this.roamingPoint) this.roamingAperture.removeAttribute("d");
      this.roamingPoint = null;
      return;
    }

    const shape = aperturePath(matrix.inverse(), point, this.roamingPoint ?? point, radius);
    if (this.roamingAperture.getAttribute("d") !== shape) this.roamingAperture.setAttribute("d", shape);
    this.roamingPoint = point;
  }

  tap(point: Point): void {
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return;
    this.reset();
    this.touchAnchor = new DOMPoint(point.x, point.y).matrixTransform(matrix.inverse());
  }

  reset(): void {
    this.hovering = false;
    this.pointer = null;
    this.touchAnchor = null;
    this.center = null;
    this.trail = null;
    this.radius = 0;
    this.samples = [];
    this.lastSample = null;
    this.aperture.removeAttribute("d");
    this.wake.forEach((crest) => crest.removeAttribute("d"));
  }

  setFull(full: boolean): void {
    this.paper.style.display = full ? "none" : "";
  }

  render(now: number, elapsed: number): boolean {
    if (!this.pointer && !this.touchAnchor) return false;
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return false;
    const inverse = matrix.inverse();
    const pointer = this.touchAnchor?.matrixTransform(matrix) ?? this.pointer;
    if (!pointer) return false;

    const mouseRadius = Math.min(118, Math.max(88, window.innerWidth * .078));
    const target = this.touchAnchor
      ? Math.min(60, this.svg.getBoundingClientRect().width * .35)
      : this.hovering ? mouseRadius : 0;

    const lead = this.center ?? { ...pointer };
    const followStep = this.touchAnchor ? 1 : 1 - Math.exp(-elapsed / 150);
    lead.x += (pointer.x - lead.x) * followStep;
    lead.y += (pointer.y - lead.y) * followStep;
    const centerMoving = Math.hypot(lead.x - pointer.x, lead.y - pointer.y) > .35;
    if (!centerMoving) {
      lead.x = pointer.x;
      lead.y = pointer.y;
    }
    this.center = lead;

    const trail = this.trail ?? { ...lead };
    const trailingStep = 1 - Math.exp(-elapsed / 48);
    const radiusStep = 1 - Math.exp(-elapsed / (target ? 70 : 34));
    trail.x += (lead.x - trail.x) * trailingStep;
    trail.y += (lead.y - trail.y) * trailingStep;
    this.radius = this.touchAnchor ? target : this.radius + (target - this.radius) * radiusStep;

    const radiusMoving = Math.abs(this.radius - target) > .4;
    const trailMoving = Math.hypot(trail.x - lead.x, trail.y - lead.y) > .35;
    if (!radiusMoving) this.radius = target;
    this.trail = trailMoving ? trail : { ...lead };

    if (this.radius > 0) this.aperture.setAttribute("d", aperturePath(inverse, lead, this.trail, this.radius));
    else this.aperture.removeAttribute("d");

    // The trailing droplets contract on the map as the lead moves on.
    this.samples = this.samples.filter(({ start }) => now - start < WAKE_LIFETIME);
    this.wake.forEach((crest, index) => {
      const sample = this.samples[index];
      if (!sample) {
        crest.removeAttribute("d");
        return;
      }
      const age = Math.max(0, (now - sample.start) / WAKE_LIFETIME);
      const size = mouseRadius * .48 * (1 - age) ** .65;
      sample.anchor ??= new DOMPoint(sample.point.x, sample.point.y).matrixTransform(inverse);
      const center = sample.anchor.matrixTransform(matrix);
      const tail = { x: center.x + center.x - lead.x, y: center.y + center.y - lead.y };
      crest.setAttribute("d", aperturePath(inverse, center, tail, size));
      crest.setAttribute("opacity", String(Math.min(1, (1 - age) * 1.65)));
    });

    if (!this.radius && !this.samples.length) this.reset();
    return radiusMoving || (target > 0 && (centerMoving || trailMoving)) || this.samples.length > 0;
  }
}

function activate(
  map: HTMLElement,
  toggle: HTMLButtonElement,
  hint: HTMLElement,
  frames: RevealFrame[],
): void {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let full = false;
  let cursor: Point | undefined;
  let animation = 0;
  let previousTime = 0;
  let touch: { id: number; point: Point } | undefined;

  const schedule = () => {
    if (!animation && !document.hidden && !reduced.matches && !full) {
      animation = requestAnimationFrame(render);
    }
  };

  function render(now: number): void {
    animation = 0;
    const elapsed = previousTime ? Math.min(now - previousTime, 50) : 16;
    const moving = frames.map((frame) => frame.render(now, elapsed)).some(Boolean);
    previousTime = moving ? now : 0;
    if (moving) schedule();
  }

  const reset = () => {
    cancelAnimationFrame(animation);
    animation = 0;
    previousTime = 0;
    cursor = undefined;
    frames.forEach((frame) => {
      frame.reset();
      frame.showRoaming(null);
    });
  };

  function followCursor(): void {
    if (!cursor || reduced.matches || full) return;
    for (const frame of frames) {
      if (frame.contains(cursor, 50)) frame.hover(cursor);
      else frame.leave();
    }
    schedule();
  }

  window.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    cursor = { x: event.clientX, y: event.clientY };
    followCursor();
  }, { passive: true });

  map.addEventListener("atlas:map-move", followCursor);
  map.addEventListener("atlas:roaming-pointer", (event) => {
    if (full || reduced.matches || document.hidden) return;
    const { detail } = event as CustomEvent<Point | null>;
    frames.forEach((frame) => frame.showRoaming(detail));
  });
  document.addEventListener("pointerleave", () => {
    cursor = undefined;
    frames.forEach((frame) => frame.leave());
    schedule();
  });

  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" && event.isPrimary && !full && !reduced.matches
        && !(event.target instanceof Element && event.target.closest("a, button"))) {
      touch = { id: event.pointerId, point: { x: event.clientX, y: event.clientY } };
    }
  }, { passive: true });
  window.addEventListener("pointerup", (event) => {
    if (touch?.id !== event.pointerId) return;
    const point = { x: event.clientX, y: event.clientY };
    if (!full && !reduced.matches && Math.hypot(point.x - touch.point.x, point.y - touch.point.y) < TAP_SLOP) {
      const frame = [...frames].reverse().find((candidate) => candidate.contains(point, 0));
      if (frame) {
        reset();
        frame.tap(point);
        schedule();
      }
    }
    touch = undefined;
  }, { passive: true });
  window.addEventListener("pointercancel", () => { touch = undefined; }, { passive: true });
  document.addEventListener("visibilitychange", reset);
  reduced.addEventListener("change", reset);
  toggle.addEventListener("click", () => {
    reset();
    full = !full;
    frames.forEach((frame) => frame.setFull(full));
    map.dataset.mapState = full ? "satellite" : "relief";
    toggle.setAttribute("aria-pressed", String(full));
    hint.textContent = full ? "Satellite imagery shown." : "Ivory relief map shown.";
  });
  map.dataset.mapState = "relief";
  toggle.hidden = false;
}

export async function mountMap(): Promise<void> {
  const map = document.querySelector<HTMLElement>("[data-map]");
  const toggle = document.querySelector<HTMLButtonElement>("[data-map-toggle]");
  const hint = document.querySelector<HTMLElement>("[data-map-hint]");
  if (!map || !toggle || !hint) return;

  try {
    const { frames }: { frames: MapFrame[] } = await (await fetchLocal("manifest.json")).json();
    const mounts = Array.from(map.querySelectorAll<HTMLElement>("[data-map-frame]"));
    const prepared = await Promise.all(mounts.map(async (mount) => {
      const frame = frames.find(({ id }) => id === mount.dataset.mapFrame);
      if (!frame) throw new Error("Map frame missing from the manifest");
      return { mount, frame: await prepareFrame(frame) };
    }));
    for (const { mount, frame } of prepared) mount.replaceChildren(frame.svg);
    activate(map, toggle, hint, prepared.map(({ frame }) => frame));
  } catch {
    hint.textContent = "Satellite imagery is unavailable.";
  }
}
