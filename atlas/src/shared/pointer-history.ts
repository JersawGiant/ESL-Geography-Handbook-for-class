interface Point {
  x: number;
  y: number;
}

interface Sample extends Point {
  time: number;
}

export function createPointerHistory(duration: number) {
  const samples: Sample[] = [];

  function record(point: Point, time: number): void {
    const last = samples.at(-1);
    if (!last || time > last.time) {
      samples.push({ ...point, time });
    }
  }

  function pointAt(time: number): Point | undefined {
    const first = samples[0];
    if (!first || time <= first.time) return first;
    for (let index = 1; index < samples.length; index++) {
      const previous = samples[index - 1];
      const next = samples[index];
      if (!previous || !next || time > next.time) continue;
      const progress = (time - previous.time) / (next.time - previous.time);
      return {
        x: previous.x + (next.x - previous.x) * progress,
        y: previous.y + (next.y - previous.y) * progress,
      };
    }
    return samples.at(-1);
  }

  function trim(now: number): void {
    const oldest = now - duration;
    while ((samples[1]?.time ?? Infinity) <= oldest) samples.shift();
  }

  function clear(): void {
    samples.length = 0;
  }

  return { record, pointAt, trim, clear };
}
