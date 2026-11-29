/**
 * Storage wrappers.
 * Every read is validated; every write reports whether it landed so callers can
 * continue in memory when storage is denied (private mode, quota, policy).
 */

const PREFIX = "a9k56";

function key(name: string, version: number): string {
  return `${PREFIX}:${name}:v${version}`;
}

function store(): Storage | null {
  try {
    const probe = `${PREFIX}:probe`;
    const s = window.localStorage;
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

function session(): Storage | null {
  try {
    const probe = `${PREFIX}:probe-session`;
    const s = window.sessionStorage;
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

export interface ReadResult<T> {
  value: T | null;
  /** false when storage existed but the payload failed validation. */
  valid: boolean;
  /** false when storage itself was unavailable. */
  persistent: boolean;
}

/** Read and validate a versioned local-storage value. */
export function readLocal<T>(
  name: string,
  version: number,
  validate: (input: unknown) => input is T,
): ReadResult<T> {
  const s = store();
  if (!s) return { value: null, valid: false, persistent: false };
  const raw = s.getItem(key(name, version));
  if (raw === null) return { value: null, valid: true, persistent: true };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validate(parsed)) return { value: null, valid: false, persistent: true };
    return { value: parsed, valid: true, persistent: true };
  } catch {
    return { value: null, valid: false, persistent: true };
  }
}

/** Write a versioned local-storage value. Returns false when it did not persist. */
export function writeLocal(name: string, version: number, value: unknown): boolean {
  const s = store();
  if (!s) return false;
  try {
    s.setItem(key(name, version), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Read and validate a versioned session-storage value. */
export function readSession<T>(
  name: string,
  version: number,
  validate: (input: unknown) => input is T,
): ReadResult<T> {
  const s = session();
  if (!s) return { value: null, valid: false, persistent: false };
  const raw = s.getItem(key(name, version));
  if (raw === null) return { value: null, valid: true, persistent: true };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validate(parsed)) return { value: null, valid: false, persistent: true };
    return { value: parsed, valid: true, persistent: true };
  } catch {
    return { value: null, valid: false, persistent: true };
  }
}

/** Write a versioned session-storage value. Returns false when it did not persist. */
export function writeSession(name: string, version: number, value: unknown): boolean {
  const s = session();
  if (!s) return false;
  try {
    s.setItem(key(name, version), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearLocal(name: string, version: number): void {
  store()?.removeItem(key(name, version));
}

export function clearSession(name: string, version: number): void {
  session()?.removeItem(key(name, version));
}