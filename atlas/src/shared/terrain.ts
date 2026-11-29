import { createPointerHistory } from "./pointer-history.js";
import { asset } from "./urls.js";

const POINTER_SETTLE_TIME = 180;
const POINTER_FRAME_INTERVAL = 1000 / 30;
const SETTLE_FRAME_INTERVAL = 1000 / 22;
const IDLE_FRAME_INTERVAL = 1000 / 16;
const TOUCH_FRAME_INTERVAL = 1000 / 22;
const FULL_TURN = 2 * Math.PI;
const REST_LIFT = .22;
const TRAIL_DELAY = 840;
const TRAIL_SETTLE = 145;
const NATIVE_CURSOR_TARGET = [
  "a", "button", "input", "select", "textarea", "summary", "label",
  "[role='button']", "[contenteditable]", "p", "h1", "h2", "h3", "h4", "li", "figcaption",
].join(", ");

const VERTEX = `
attribute vec2 point;
void main() { gl_Position = vec4(point, 0., 1.); }
`;

const FRAGMENT = `
precision mediump float;
uniform sampler2D terrain;
uniform vec2 viewport;
uniform vec4 pressure;
uniform vec2 trailCenters[3];
uniform vec4 trailBounds;
uniform vec4 roamingPressure;
uniform vec2 current;

float applyLift(vec2 delta, float distanceSquared, vec2 field, inout vec2 warp, inout float light) {
  if (field.y <= 0. || distanceSquared >= field.x * field.x) return 0.;
  float distance = sqrt(distanceSquared) / field.x;
  float lift = (1. - smoothstep(.12, 1., distance)) * field.y;
  warp -= delta * lift * .19;
  light -= dot(delta / field.x, vec2(.45, .82)) * lift * .07;
  return lift;
}

vec2 nearestOnSegment(vec2 position, vec2 start, vec2 end) {
  vec2 direction = end - start;
  float progress = clamp(dot(position - start, direction) / max(dot(direction, direction), .00003), 0., 1.);
  return start + direction * progress;
}

vec3 trailDistance(vec2 position) {
  vec2 head = position - pressure.xy;
  if (any(lessThan(position, trailBounds.xy)) || any(greaterThan(position, trailBounds.zw))) {
    return vec3(head, dot(head, head));
  }

  vec2 nearHead = position - nearestOnSegment(position, pressure.xy, trailCenters[0]);
  vec2 nearMiddle = position - nearestOnSegment(position, trailCenters[0], trailCenters[1]);
  vec2 nearTail = position - nearestOnSegment(position, trailCenters[1], trailCenters[2]);
  vec3 distances = vec3(dot(nearHead, nearHead), dot(nearMiddle, nearMiddle), dot(nearTail, nearTail));
  float nearestDistance = min(distances.x, min(distances.y, distances.z));

  // Blend the direction of the relief where the trail folds back across itself.
  // Use the nearest distance for strength so overlapping passes do not stack.
  float blendWidth = pressure.z * pressure.z * .15;
  vec3 weights = 1. - smoothstep(vec3(0.), vec3(blendWidth), distances - nearestDistance);
  vec2 delta = (nearHead * weights.x + nearMiddle * weights.y + nearTail * weights.z)
    / (weights.x + weights.y + weights.z);
  return vec3(delta, nearestDistance);
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, viewport.y - gl_FragCoord.y);
  vec2 p = screen / viewport.y;
  float tide = dot(p, vec2(13., 9.)) - current.x;
  float crosswave = dot(p, vec2(7., -17.)) + current.x * 2.;
  vec2 warp = vec2(sin(tide), cos(crosswave)) * .0028 * current.y;
  float light = (cos(tide) + .4 * sin(crosswave)) * .009 * current.y;
  vec3 trail = trailDistance(p);
  float pointerLift = applyLift(trail.xy, trail.z, pressure.zw, warp, light);
  vec2 roamingDelta = p - roamingPressure.xy;
  float roamingLift = applyLift(roamingDelta, dot(roamingDelta, roamingDelta), roamingPressure.zw, warp, light);
  float lift = max(pointerLift, roamingLift);
  vec2 uv = (screen / viewport - .5) +
    warp * vec2(viewport.y / viewport.x, 1.);
  float ratio = viewport.x / viewport.y / (1500. / 1150.);
  uv *= .94 * vec2(min(ratio, 1.), min(1. / ratio, 1.));
  vec3 tile = texture2D(terrain, uv + vec2(.5)).rgb;
  float tone = dot(tile, vec3(.36, .52, .12));
  float pigment = .98 - max(0., tone - .077) * (.79 + lift * .82);
  gl_FragColor = vec4(clamp(pigment + light, .56, 1.),
                      clamp(pigment + light * .9, .56, 1.),
                      clamp(pigment + light * .76, .56, 1.),1.);
}
`;

interface Point {
  x: number;
  y: number;
}

function createRoamingPointer() {
  let from = { x: .34, y: .74 };
  let to = { x: .71, y: .60 };
  let duration = 660;
  let pause = 280;
  let bend = .16;
  let elapsed = 0;

  function advance(delta: number): Point {
    elapsed += delta;
    if (elapsed >= duration + pause) {
      elapsed -= duration + pause;
      from = to;
      if (Math.random() < .34) {
        const clamp = (value: number) => Math.max(.13, Math.min(.87, value));
        to = {
          x: clamp(from.x + (Math.random() - .5) * .31),
          y: clamp(from.y + (Math.random() - .5) * .27),
        };
      } else {
        to = { x: .13 + Math.random() * .74, y: .16 + Math.random() * .68 };
      }
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      duration = 320 + distance * 900 + Math.random() * 260;
      pause = 210 + Math.random() * 880;
      bend = (Math.random() - .5) * .46;
    }

    const progress = Math.min(elapsed / duration, 1);
    const t = progress * progress * (3 - 2 * progress);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const curve = t * (1 - t) * bend;
    return { x: from.x + dx * t - dy * curve, y: from.y + dy * t + dx * curve };
  }

  return { advance };
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function createSurface(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const vertices = gl.createBuffer();
  const texture = gl.createTexture();
  if (!vertices || !texture) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, "point");
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const viewport = gl.getUniformLocation(program, "viewport");
  const pressure = gl.getUniformLocation(program, "pressure");
  const trailCenters = gl.getUniformLocation(program, "trailCenters[0]");
  const trailBounds = gl.getUniformLocation(program, "trailBounds");
  const roamingPressure = gl.getUniformLocation(program, "roamingPressure");
  const current = gl.getUniformLocation(program, "current");
  return { gl, viewport, pressure, trailCenters, trailBounds, roamingPressure, current };
}

export async function mountTerrain(): Promise<void> {
  const backdrop = document.querySelector<HTMLCanvasElement>("[data-water]");
  if (!backdrop) return;
  const canvas = backdrop;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(pointer: coarse)");
  const image = new Image();
  image.src = asset("map/terrain-ground.webp");
  try {
    await image.decode();
  } catch {
    return;
  }

  const surface = createSurface(canvas);
  if (!surface) return;
  const { gl, viewport, pressure, trailCenters, trailBounds, roamingPressure, current } = surface;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
  const pixelBudget = canvas.parentElement?.classList.contains("atlas-scene--quiet") ? 660_000 : 850_000;
  const cursor = document.createElement("span");
  cursor.className = "atlas-cursor";
  cursor.setAttribute("aria-hidden", "true");
  cursor.hidden = true;
  document.body.append(cursor);
  const history = createPointerHistory(TRAIL_DELAY);
  const centers = new Float32Array(6);
  const roamingPointer = createRoamingPointer();
  const map = document.querySelector<HTMLElement>("[data-map]");

  let pointer: Point | undefined;
  let source: Point | undefined;
  let previousPointer: Point | undefined;
  let motionBoost = 0;
  let tail: Point | undefined;
  let lift = 0;
  let dotFrame = 0;
  let aspect = 1;
  let viewportHeight = 1;
  let radius = .26;
  let lastPointerMove = -Infinity;
  let lastDraw = -Infinity;
  let frame = 0;
  let timer = 0;
  let active = true;

  function frameInterval(now: number): number {
    if (now - lastPointerMove < POINTER_SETTLE_TIME) return POINTER_FRAME_INTERVAL;
    if (lift > .02 && (!pointer || Math.abs(lift - REST_LIFT) > .02)) return SETTLE_FRAME_INTERVAL;
    return touch.matches ? TOUCH_FRAME_INTERVAL : IDLE_FRAME_INTERVAL;
  }

  function renderCursor(): void {
    dotFrame = 0;
    const target = pointer && document.elementFromPoint(pointer.x, pointer.y);
    const show = Boolean(target && !target.closest(NATIVE_CURSOR_TARGET));
    cursor.hidden = !show;
    document.body.classList.toggle("has-terrain-cursor", show);
    if (show && pointer) cursor.style.transform = `translate3d(${pointer.x}px, ${pointer.y}px, 0)`;
  }

  function scheduleCursor(): void {
    if (!dotFrame && pointer && !document.hidden) dotFrame = requestAnimationFrame(renderCursor);
  }

  function draw(now: number): void {
    frame = 0;
    if (!active || document.hidden) return;
    const animate = !reduced.matches;
    const elapsed = now - lastDraw;
    if (animate && elapsed < frameInterval(now) - 4) {
      schedule();
      return;
    }
    lastDraw = now;

    const dt = Math.min(elapsed, 75);
    let targetLift = 0;
    if (animate && pointer) {
      history.record(pointer, now);
      const speed = previousPointer
        ? Math.hypot(pointer.x - previousPointer.x, pointer.y - previousPointer.y) / Math.max(dt, 16)
        : 0;
      motionBoost += (Math.min(.72, speed * .38) - motionBoost) * (1 - Math.exp(-dt / 95));
      previousPointer = pointer;
      source ??= { ...pointer };
      const follow = 1 - Math.exp(-dt / 145);
      source.x += (pointer.x - source.x) * follow;
      source.y += (pointer.y - source.y) * follow;
      const tailTarget = history.pointAt(now - TRAIL_DELAY) ?? pointer;
      tail ??= { ...tailTarget };
      const settle = 1 - Math.exp(-dt / TRAIL_SETTLE);
      tail.x += (tailTarget.x - tail.x) * settle;
      tail.y += (tailTarget.y - tail.y) * settle;

      const length = Math.hypot(pointer.x - tail.x, pointer.y - tail.y);
      targetLift = REST_LIFT + Math.min(.72, Math.max(motionBoost, length / 640));
    }
    history.trim(now);

    const blend = 1 - Math.exp(-dt / 135);
    lift += (targetLift - lift) * blend;
    if (lift < .007 && !pointer) {
      lift = 0;
      source = undefined;
      tail = undefined;
    }

    const head = pointer ?? (source && history.pointAt(now)) ?? source;
    gl.uniform4f(pressure, (head?.x ?? 0) / viewportHeight,
      (head?.y ?? 0) / viewportHeight, radius, lift);
    const middle = source && (history.pointAt(now - 395) ?? source);
    if (head && source && tail && middle && [source, middle, tail].some(
      (point) => Math.hypot(head.x - point.x, head.y - point.y) > 2,
    )) {
      centers[0] = source.x / viewportHeight;
      centers[1] = source.y / viewportHeight;
      centers[2] = middle.x / viewportHeight;
      centers[3] = middle.y / viewportHeight;
      centers[4] = tail.x / viewportHeight;
      centers[5] = tail.y / viewportHeight;
      gl.uniform2fv(trailCenters, centers);
      gl.uniform4f(trailBounds,
        Math.min(head.x, source.x, middle.x, tail.x) / viewportHeight - radius,
        Math.min(head.y, source.y, middle.y, tail.y) / viewportHeight - radius,
        Math.max(head.x, source.x, middle.x, tail.x) / viewportHeight + radius,
        Math.max(head.y, source.y, middle.y, tail.y) / viewportHeight + radius);
    } else {
      gl.uniform4f(trailBounds, 0, 0, 0, 0);
    }

    const roam = roamingPointer.advance(animate && Number.isFinite(elapsed) ? Math.min(elapsed, 100) : 0);
    const roamingLift = touch.matches ? .56 : .23;
    const depth = animate ? roamingLift * (1 - lift * .4) : 0;
    gl.uniform4f(roamingPressure, roam.x * aspect, roam.y, radius * (touch.matches ? 1.08 : .82), depth);
    map?.dispatchEvent(new CustomEvent("atlas:roaming-pointer", {
      detail: animate ? { x: roam.x * aspect * viewportHeight, y: roam.y * viewportHeight } : null,
    }));
    gl.uniform2f(current, (now / 1300) % FULL_TURN, Number(animate));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (elapsed === Infinity) canvas.classList.add("is-rendering");
    if (animate) schedule();
  }

  function requestFrame(): void {
    timer = 0;
    frame = requestAnimationFrame(draw);
  }

  function schedule(reschedule = false): void {
    if (!active || frame || document.hidden) return;
    if (timer && !reschedule) return;
    window.clearTimeout(timer);
    const now = performance.now();
    const wait = reduced.matches ? 0 : lastDraw + frameInterval(now) - now;
    if (wait > 8) timer = window.setTimeout(requestFrame, wait - 8);
    else requestFrame();
  }

  function stop(): void {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    frame = 0;
    timer = 0;
  }

  function clearPointer(): void {
    pointer = undefined;
    previousPointer = undefined;
    motionBoost = 0;
    lastPointerMove = -Infinity;
    cancelAnimationFrame(dotFrame);
    renderCursor();
  }

  function restart(): void {
    stop();
    clearPointer();
    source = undefined;
    history.clear();
    tail = undefined;
    lift = 0;
    lastDraw = -Infinity;
    schedule();
  }

  function resize(): void {
    const width = Math.max(1, canvas.clientWidth);
    viewportHeight = Math.max(1, canvas.clientHeight);
    aspect = width / viewportHeight;
    radius = Math.min(300, Math.max(150, Math.min(width, viewportHeight) * .29)) / viewportHeight;
    const scale = Math.min(1.15, 1280 / width, Math.sqrt(pixelBudget / (width * viewportHeight)));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(viewportHeight * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(viewport, canvas.width, canvas.height);
    lastDraw = -Infinity;
    schedule(true);
  }

  canvas.addEventListener("webglcontextlost", () => {
    active = false;
    stop();
    clearPointer();
    history.clear();
    tail = undefined;
    map?.dispatchEvent(new CustomEvent("atlas:roaming-pointer", { detail: null }));
    canvas.classList.remove("is-rendering");
  });
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("scroll", scheduleCursor, { passive: true });
  document.addEventListener("pointerleave", clearPointer);
  document.addEventListener("visibilitychange", restart);
  reduced.addEventListener("change", restart);
  window.addEventListener("blur", clearPointer);
  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse") clearPointer();
  }, { passive: true });
  window.addEventListener("pointermove", (event) => {
    if (!active || event.pointerType !== "mouse" || reduced.matches) return;
    const now = performance.now();
    const waking = now - lastPointerMove >= POINTER_SETTLE_TIME;
    if (!pointer) {
      history.clear();
      source = undefined;
      tail = undefined;
    }
    lastPointerMove = now;
    pointer = { x: event.clientX, y: event.clientY };
    scheduleCursor();
    if (waking) schedule(true);
  }, { passive: true });

  resize();
}
