/**
 * Download the self-hosted font subsets used by the handbook and emit
 * `public/assets/fonts/fonts.css` with the exact @font-face blocks Google
 * serves, including per-subset `unicode-range`.
 *
 * Vietnamese body text needs the `vietnamese` subset; the `latin` subset alone
 * does not carry the diacritics, so both are fetched for every family.
 *
 * Run with `npm run prepare:fonts`. Network is required once; builds do not.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = join(root, "public", "assets", "fonts");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const FAMILIES = [
  {
    query: "family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700",
    slug: "bricolage-grotesque",
    name: "Bricolage Grotesque",
  },
  {
    query: "family=Source+Sans+3:wght@400;600",
    slug: "source-sans-3",
    name: "Source Sans 3",
  },
  {
    query: "family=Lexend:wght@300;600",
    slug: "lexend",
    name: "Lexend",
  },
  {
    query: "family=Dancing+Script:wght@400;600;700",
    slug: "dancing-script",
    name: "Dancing Script",
  },
];

const KEEP_SUBSETS = new Set(["latin", "vietnamese"]);

function parseBlocks(css) {
  const blocks = [];
  const re = /\/\*\s*([a-z0-9-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/gi;
  let m;
  while ((m = re.exec(css)) !== null) {
    const subset = m[1];
    const body = m[2];
    const weight = /font-weight:\s*(\d+)/.exec(body)?.[1];
    const style = /font-style:\s*([a-z]+)/.exec(body)?.[1] ?? "normal";
    const range = /unicode-range:\s*([^;]+);/.exec(body)?.[1]?.trim();
    const url = /url\((https:[^)]+\.woff2)\)/.exec(body)?.[1];
    if (!weight || !url) continue;
    blocks.push({ subset, weight, style, range, url });
  }
  return blocks;
}

async function main() {
  await mkdir(outDir, { recursive: true });

  const faces = [];
  let total = 0;

  for (const family of FAMILIES) {
    const res = await fetch(`https://fonts.googleapis.com/css2?${family.query}&display=swap`, {
      headers: { "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`CSS request failed ${res.status} for ${family.query}`);
    const blocks = parseBlocks(await res.text()).filter((b) => KEEP_SUBSETS.has(b.subset));
    if (blocks.length === 0) throw new Error(`No usable subsets for ${family.query}`);

    for (const block of blocks) {
      const name = `${family.slug}-latin-${block.weight}.woff2`;
      const file = block.subset === "latin" ? name : `${family.slug}-vietnamese-${block.weight}.woff2`;

      const font = await fetch(block.url);
      if (!font.ok) throw new Error(`Font download failed ${font.status} for ${file}`);
      const buf = Buffer.from(await font.arrayBuffer());
      total += buf.length;
      await writeFile(join(outDir, file), buf);

      faces.push(
        [
          "@font-face {",
          `  font-family: "${family.name}";`,
          `  font-style: ${block.style};`,
          `  font-weight: ${block.weight};`,
          "  font-display: swap;",
          `  src: url("./${file}") format("woff2");`,
          block.range ? `  unicode-range: ${block.range};` : null,
          "}",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    }
  }

  await writeFile(join(outDir, "fonts.css"), `${faces.join("\n\n")}\n`);
  console.log(`wrote fonts.css with ${faces.length} faces, ${(total / 1024).toFixed(1)} kB total`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});