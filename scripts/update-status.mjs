// Redraws the two status cards in the profile README from live data.
// Runs daily in .github/workflows/status.yml. No dependencies.
import { readFile, writeFile } from "node:fs/promises";

const SITE = "https://napatdev.com";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,'Noto Sans Thai',sans-serif";
const THEMES = {
  light: { bg: "#fbfcfe", line: "#dfe5ee", text: "#131922", sub: "#566173", accent: "#3f6fe0" },
  dark: { bg: "#161b22", line: "#2a3340", text: "#f0f4fa", sub: "#9aa7b8", accent: "#6d9bff" },
};

const escapeXml = (value) =>
  value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
const shorten = (value, max) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
const get = (url) => fetch(url, { signal: AbortSignal.timeout(15_000) });

async function getText(url) {
  const response = await get(url);
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

// Three attempts, so one slow response does not mark the site as down.
async function isOnline() {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      if ((await get(SITE)).ok) return true;
    } catch {
      // Network error or timeout: try again.
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  return false;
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

async function drawCard(name, { icon, title, sub }) {
  for (const [theme, colors] of Object.entries(THEMES)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="76" viewBox="0 0 400 76" role="img" aria-label="${escapeXml(`${title}. ${sub}`)}">
  <rect x=".5" y=".5" width="399" height="75" rx="14" fill="${colors.bg}" stroke="${colors.line}"/>
  ${icon(colors)}
  <g font-family="${FONT}">
    <text x="46" y="34" font-size="15" font-weight="600" fill="${colors.text}">${escapeXml(title)}</text>
    <text x="46" y="55" font-size="12.5" fill="${colors.sub}">${escapeXml(sub)}</text>
  </g>
</svg>
`;
    await writeFile(`assets/status/${name}-${theme}.svg`, svg);
  }
}

const online = await isOnline();
// The month is the only date shown, so the image changes at least monthly
// without a commit every day.
const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date());
await drawCard("site", {
  icon: () => `<circle cx="26" cy="29" r="6" fill="${online ? "#22c55e" : "#f59e0b"}"/>`,
  title: online ? "napatdev.com is online" : "napatdev.com is not responding",
  sub: `Checked daily · ${month}`,
});

// If the note lookup fails, the previous card and link stay in place.
try {
  const note = await getLatestNote();
  await drawCard("note", {
    icon: ({ accent }) =>
      `<path d="M20 20h9l4 4v14H20z M23.500 28h6 M23.500 32.500h6" fill="none" stroke="${accent}" stroke-width="1.600" stroke-linejoin="round" stroke-linecap="round"/>`,
    title: shorten(note.title, 44),
    sub: "Latest note on napatdev.com",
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
