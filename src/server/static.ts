import { join, normalize, sep } from "node:path";

const root = join(import.meta.dir, "..", "..");

// Each URL prefix maps to a folder in the repo.
const mounts: [prefix: string, dir: string][] = [
  ["/assets/", join(root, "assets")],
  ["/", join(root, "public")],
];

// The file a request path should serve, or null if it is outside every mount.
export function resolveStatic(pathname: string): string | null {
  const path = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
  for (const [prefix, dir] of mounts) {
    if (!path.startsWith(prefix)) continue;
    let rest: string;
    try {
      rest = decodeURIComponent(path.slice(prefix.length));
    } catch {
      return null;
    }
    const file = normalize(join(dir, rest));
    return file.startsWith(dir + sep) ? file : null;
  }
  return null;
}
