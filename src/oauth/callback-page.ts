import { brandStarPath, brandStars } from "@asterism-app/ui/brand/geometry";
import { applicationBrand } from "../shared/application.ts";

/** Inline styles only; the page loads nothing else. */
export const callbackPageSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const mark = `<svg viewBox="0 0 24 24" aria-hidden="true">${brandStars.map(({ x, y }) => `<path d="${brandStarPath}" transform="translate(${x} ${y})"/>`).join("")}</svg>`;

/* Neutral page tones follow the website; the tile uses the application icon palette. */
const styles = `
:root {
  color-scheme: light dark;
  --bg: #eceeef; --surface: #f8f9f9; --ink: #181b1e; --ink-2: #5b6268; --ink-3: #8a9198; --line: #ccd1d5; --grid: #c3c8cc;
  --shadow: 0 1px 0 rgb(24 27 30 / 0.04), 0 18px 40px -22px rgb(24 27 30 / 0.32);
  --tile-from: #e7f5a3; --tile-to: #cbe66b; --tile-mark: #203e35; --tile-edge: rgb(247 255 218 / 0.8);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1b1e21; --surface: #23272a; --ink: #e5e8ea; --ink-2: #9aa1a7; --ink-3: #6c737a; --line: #353a3f; --grid: #3a4045;
    --shadow: 0 1px 0 rgb(255 255 255 / 0.04) inset, 0 20px 44px -24px rgb(0 0 0 / 0.8);
    --tile-from: #29483f; --tile-to: #142d27; --tile-mark: #dcef91; --tile-edge: rgb(102 134 119 / 0.7);
  }
}
* { box-sizing: border-box; margin: 0; }
html, body { height: 100%; }
body {
  display: grid; grid-template-rows: 1fr auto; place-items: center; padding: 24px;
  background: radial-gradient(circle at center, var(--grid) 1px, transparent 1.5px) 0 0 / 22px 22px, var(--bg);
  color: var(--ink);
  font: 15px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
  -webkit-font-smoothing: antialiased;
}
body::before {
  content: ""; position: fixed; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse 60% 55% at 50% 45%, transparent 0%, var(--bg) 100%);
}
main {
  position: relative; width: min(100%, 400px); padding: 40px 36px 32px; text-align: center;
  background: var(--surface); border: 1px solid var(--line); border-radius: 20px; box-shadow: var(--shadow);
  animation: arrive 320ms cubic-bezier(0.2, 0.7, 0.1, 1) both;
}
.tile {
  width: 64px; height: 64px; margin: 0 auto 28px; padding: 4px; border-radius: 15px;
  background: linear-gradient(155deg, var(--tile-from), var(--tile-to));
  box-shadow: 0 0 0 1px var(--tile-edge) inset, 0 8px 18px -10px rgb(18 39 31 / 0.55);
}
.tile svg { display: block; width: 100%; height: 100%; fill: var(--tile-mark); }
h1 { font-size: 20px; line-height: 1.3; font-weight: 600; letter-spacing: -0.012em; text-wrap: balance; }
p { margin-top: 10px; color: var(--ink-2); text-wrap: pretty; }
footer {
  position: relative; display: flex; align-items: center; gap: 8px; padding-top: 24px;
  color: var(--ink-3); font-size: 13px; font-weight: 500; letter-spacing: 0.01em;
}
footer svg { width: 16px; height: 16px; fill: currentColor; }
@keyframes arrive { from { opacity: 0; transform: translateY(6px); } }
@media (prefers-reduced-motion: reduce) { main { animation: none; } }
`;

function page(title: string, detail: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · ${applicationBrand.en}</title>
<style>${styles}</style>
</head>
<body>
<main>
<div class="tile">${mark}</div>
<h1>${title}</h1>
<p>${detail}</p>
</main>
<footer>${mark}${applicationBrand.en}</footer>
</body>
</html>
`;
}

/** The browser sees this before the token exchange finishes, so it reports receipt rather than success. */
export const receivedPage = page("Authorization received", `Return to ${applicationBrand.en} to finish connecting. You can close this tab.`);
export const invalidPage = page("This authorization link is no longer valid", `Start authorization again from ${applicationBrand.en}.`);
