/**
 * Base-aware URL helpers.
 *
 * Each route document declares its own relative prefix in `<html data-root>`:
 * `./` for the home cover, `../` for the nested handbook and challenge routes.
 * That keeps direct links, refresh and sub-directory hosting correct without a
 * build-time absolute base. When no prefix is declared we fall back to Vite's
 * `BASE_URL`.
 */

const declared: string | undefined =
  typeof document === "undefined" ? undefined : document.documentElement.dataset.root;

const BASE: string =
  declared && declared.length > 0 ? declared : import.meta.env.BASE_URL || "/";

function join(base: string, path: string): string {
  const clean = path.replace(/^\/+/, "");
  if (base.endsWith("/")) return `${base}${clean}`;
  return `${base}/${clean}`;
}

/** Resolve a static asset shipped in `public/`. */
export function asset(path: string): string {
  return join(BASE, `assets/${path.replace(/^\/+/, "")}`);
}

/** Resolve an in-app route. */
export function route(path: string): string {
  const clean = path.replace(/^\/+/, "");
  return clean.length === 0 ? BASE : join(BASE, clean);
}

export { BASE };