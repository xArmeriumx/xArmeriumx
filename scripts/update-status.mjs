// Redraws the status cards in the profile README: what I am working on (from
// currently.txt), public contribution counts, and the newest note.
// Runs daily in .github/workflows/status.yml. No dependencies.
import { readFile, writeFile } from "node:fs/promises";

const SITE = "https://napatdev.com";
const USER = "xArmeriumx";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,'Noto Sans Thai',sans-serif";
const THEMES = {
  light: { bg: "#fbfcfe", line: "#dfe5ee", text: "#131922", sub: "#566173", accent: "#3f6fe0" },
  dark: { bg: "#161b22", line: "#2a3340", text: "#f0f4fa", sub: "#9aa7b8", accent: "#6d9bff" },
};

// Bars grow in once, then today's bar and the Currently dot pulse slowly, and
// the accent colour drifts across the Currently text.
// Everything is drawn in its final state, so it also reads as a still image.
const MOTION = `<style>
    @media (prefers-reduced-motion: no-preference) {
      .bar { transform-box: fill-box; transform-origin: bottom; animation: grow .7s cubic-bezier(.22,1,.36,1) backwards; }
      .today { animation: pulse 2.4s ease-in-out 1.6s infinite; }
      .tint { animation: tint 6s ease-in-out infinite; }
      .ping { transform-box: fill-box; transform-origin: center; animation: ping 2.4s ease-out infinite; }
    }
    @keyframes grow { from { transform: scaleY(0); } }
    @keyframes tint { 50% { stop-color: var(--accent); } }
    @keyframes pulse { 50% { opacity: .35; } }
    @keyframes ping { from { transform: scale(1); opacity: .6; } 75%, to { transform: scale(2.6); opacity: 0; } }
  </style>`;

const escapeXml = (value) =>
  value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
const shorten = (value, max) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);

async function getText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

// Daily counts from the signed-out contributions page, so the card can only
// show numbers that are already public. No token, repository name or commit
// text is involved.
async function getActivity() {
  const html = await getText(`https://github.com/users/${USER}/contributions`);
  const counts = new Map(
    [...html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>\s*([\d,]+|No) contribution/g)].map((match) => [
      match[1],
      match[2] === "No" ? 0 : Number(match[2].replaceAll(",", "")),
    ]),
  );
  const today = new Date().toISOString().slice(0, 10);
  const days = [...html.matchAll(/data-date="([\d-]+)" id="([^"]+)"/g)]
    .map((match) => ({ date: match[1], count: counts.get(match[2]) }))
    .filter((day) => day.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-30)
    .map((day) => day.count);
  if (days.length < 30 || days.includes(undefined)) throw new Error("Contribution page format changed");
  return days;
}

function wrap(text, max) {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (next.length <= max || !lines.at(-1)) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}

// Newest English note by publish date. Topic hubs have no publish date.
async function getLatestNote() {
  const sitemap = await getText(`${SITE}/sitemap.xml`);
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((match) => match[1])
    .filter((url) => /^https:\/\/napatdev\.com\/notes\/[a-z0-9-]+$/.test(url));
  const notes = [];
  for (const url of urls) {
    const html = await getText(url);
    const published = html.match(/"datePublished":"([^"]+)"/)?.[1];
    const headline = html.match(/"headline":("(?:[^"\\]|\\.)*")/)?.[1];
    if (published && headline) notes.push({ url, published, title: JSON.parse(headline) });
  }
  notes.sort((a, b) => b.published.localeCompare(a.published));
  if (!notes[0]) throw new Error("No published note found");
  return notes[0];
}

async function drawCard(name, { height, label, body }) {
  for (const [theme, colors] of Object.entries(THEMES)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}" viewBox="0 0 400 ${height}" role="img" aria-label="${escapeXml(label)}">
  ${MOTION}
  <rect x=".5" y=".5" width="399" height="${height - 1}" rx="14" fill="${colors.bg}" stroke="${colors.line}"/>
  <g font-family="${FONT}">
    ${body(colors)}
  </g>
</svg>
`;
    await writeFile(`assets/status/${name}-${theme}.svg`, svg);
  }
}

const currently = (await readFile("currently.txt", "utf8")).trim();
const lines = wrap(currently, 42);
if (lines.length > 2) throw new Error("currently.txt is too long: keep it to two lines of about 42 characters");
await drawCard("currently", {
  height: 104,
  label: `Currently: ${currently}`,
  body: ({ text, sub, accent }) =>
    `<linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="320" y2="0" style="--accent:${accent}">
      ${[0, 0.5, 1].map((offset) => `<stop class="tint" offset="${offset}" stop-color="${text}" style="animation-delay:${offset * 2}s"/>`).join("")}
    </linearGradient>
    <circle class="ping" cx="25" cy="25" r="4.5" fill="#22c55e" opacity="0"/>
    <circle cx="25" cy="25" r="4.5" fill="#22c55e"/>
    <text x="38" y="29.5" font-size="12.5" fill="${sub}">Currently</text>
    ${lines.map((line, index) => `<text x="20" y="${57 + index * 22}" font-size="15.5" font-weight="600" fill="url(#fade)">${escapeXml(line)}</text>`).join("\n    ")}`,
});

// If a lookup fails, the previous card stays in place.
try {
  const days = await getActivity();
  const week = days.slice(-7).reduce((total, count) => total + count, 0);
  const active = days.filter(Boolean).length;
  const max = Math.max(...days, 1);
  const summary = `${week.toLocaleString("en")} contributions`;
  await drawCard("activity", {
    height: 104,
    label: `${summary} in the last 7 days. Active ${active} of the last 30 days.`,
    body: ({ text, sub, line, accent }) =>
      `<text x="20" y="29.5" font-size="12.5" fill="${sub}">Last 7 days</text>
    <text x="20" y="57" font-size="15.5" font-weight="600" fill="${text}">${summary}</text>
    <text x="20" y="79" font-size="12.5" fill="${sub}">Active ${active} of 30 days</text>
    ${days
      .map((count, index) => {
        const bar = count ? Math.max(5, Math.round((count / max) * 64)) : 3;
        const rect = `<rect class="bar" style="animation-delay:${index * 30}ms" x="${200 + index * 6}" y="${84 - bar}" width="4" height="${bar}" rx="1.5" fill="${count ? accent : line}"/>`;
        return index === days.length - 1 ? `<g class="today">${rect}</g>` : rect;
      })
      .join("")}`,
  });
} catch (error) {
  console.warn(`Kept the previous activity card: ${error.message}`);
}

try {
  const note = await getLatestNote();
  await drawCard("note", {
    height: 76,
    label: `Latest note: ${note.title}`,
    body: ({ text, sub, accent }) =>
      `<path d="M20 20h9l4 4v14H20z M23.5 28h6 M23.5 32.5h6" fill="none" stroke="${accent}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="46" y="34" font-size="15" font-weight="600" fill="${text}">${escapeXml(shorten(note.title, 44))}</text>
    <text x="46" y="55" font-size="12.5" fill="${sub}">Latest note on napatdev.com</text>`,
  });
  const link = `<a href="${note.url}"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/status/note-dark.svg"><img src="assets/status/note-light.svg" width="400" alt="Latest note: ${escapeXml(note.title)}"></picture></a>`;
  const readme = await readFile("README.md", "utf8");
  await writeFile(
    "README.md",
    readme.replace(/(<!-- latest-note:start -->)[\s\S]*?(<!-- latest-note:end -->)/, (_, start, end) => `${start}${link}${end}`),
  );
} catch (error) {
  console.warn(`Kept the previous note card: ${error.message}`);
}
