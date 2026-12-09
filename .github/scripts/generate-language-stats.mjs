const API = "https://api.github.com";
const token = process.env.GH_TOKEN;
const username = "raiyan-510";

if (!token) {
  throw new Error("Missing GH_TOKEN. Add a read-only GitHub token as the LANGUAGE_STATS_TOKEN repository secret.");
}

const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "overseer-profile-language-stats",
};

async function github(path) {
  const response = await fetch(`${API}${path}`, { headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub API ${response.status} for ${path}: ${body.slice(0, 300)}`);
  }
  return response.json();
}

async function listOwnedRepositories() {
  const repositories = [];
  for (let page = 1; ; page += 1) {
    const batch = await github(
      `/user/repos?visibility=all&affiliation=owner&per_page=100&page=${page}`,
    );
    repositories.push(...batch);
    if (batch.length < 100) break;
  }

  return repositories.filter(
    (repo) => !repo.fork && !repo.archived && repo.owner?.login?.toLowerCase() === username,
  );
}

async function mapWithConcurrency(items, limit, callback) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await callback(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const repositories = await listOwnedRepositories();
if (repositories.length === 0) {
  throw new Error("No owned repositories were returned. Check token access and repository permissions.");
}

const languageMaps = await mapWithConcurrency(repositories, 5, async (repo) => {
  try {
    return await github(`/repos/${repo.full_name}/languages`);
  } catch (error) {
    if (String(error).includes("GitHub API 404")) return {};
    throw error;
  }
});

const totals = new Map();
for (const languages of languageMaps) {
  for (const [language, bytes] of Object.entries(languages)) {
    totals.set(language, (totals.get(language) ?? 0) + bytes);
  }
}

const ranked = [...totals.entries()]
  .filter(([, bytes]) => bytes > 0)
  .sort((a, b) => b[1] - a[1]);

if (ranked.length === 0) {
  throw new Error("GitHub returned no language data for the accessible repositories.");
}

const top = ranked.slice(0, 6);
const otherBytes = ranked.slice(6).reduce((sum, [, bytes]) => sum + bytes, 0);
if (otherBytes > 0) top.push(["Other", otherBytes]);

const totalBytes = top.reduce((sum, [, bytes]) => sum + bytes, 0);
const palette = {
  JavaScript: "#d6b45b",
  TypeScript: "#5b8fd6",
  Python: "#6d9e75",
  Java: "#bd765e",
  HTML: "#c56b55",
  CSS: "#8b79c6",
  "C++": "#a77ac2",
  C: "#7d9db8",
  "C#": "#8b75b5",
  Go: "#65aeb5",
  Rust: "#c17b54",
  PHP: "#8e9bc8",
  Shell: "#7e9b79",
  PowerShell: "#648db5",
  Other: "#777f8b",
};
const fallback = ["#9b4658", "#8a6674", "#718096", "#b17a84", "#69717e", "#a18b78"];
const colorFor = (language, index) => palette[language] ?? fallback[index % fallback.length];
const escapeXml = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const barX = 28;
const barY = 78;
const barWidth = 664;
const barHeight = 12;
let offset = 0;
const segments = top.map(([language, bytes], index) => {
  const width = (bytes / totalBytes) * barWidth;
  const segment = `<rect x="${(barX + offset).toFixed(2)}" y="${barY}" width="${Math.max(0, width).toFixed(2)}" height="${barHeight}" fill="${colorFor(language, index)}"/>`;
  offset += width;
  return segment;
}).join("");

const columns = 3;
const items = top.map(([language, bytes], index) => {
  const column = index % columns;
  const row = Math.floor(index / columns);
  const x = 28 + column * 224;
  const y = 126 + row * 42;
  const percent = ((bytes / totalBytes) * 100).toFixed(1);
  return `
    <circle cx="${x + 5}" cy="${y - 5}" r="4" fill="${colorFor(language, index)}"/>
    <text x="${x + 17}" y="${y}" class="language">${escapeXml(language)}</text>
    <text x="${x + 194}" y="${y}" text-anchor="end" class="percent">${percent}%</text>`;
}).join("");

const generatedAt = new Date().toISOString().slice(0, 10);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="220" viewBox="0 0 720 220" role="img" aria-labelledby="title description">
  <title id="title">Top programming languages across public and private repositories</title>
  <desc id="description">Aggregated GitHub language byte proportions from ${repositories.length} owned, non-fork, non-archived repositories. No repository names are displayed.</desc>
  <style>
    .heading{font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:1.6px;fill:#c9d1d9}
    .meta{font:10px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:1px;fill:#8b949e}
    .language{font:12px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;fill:#c9d1d9}
    .percent{font:600 12px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;fill:#e6edf3}
  </style>
  <rect x="0.5" y="0.5" width="719" height="219" rx="8" fill="#0d1117" stroke="#30363d"/>
  <text x="28" y="34" class="heading">TOP LANGUAGES</text>
  <text x="692" y="34" text-anchor="end" class="meta">PRIVATE + PUBLIC / ALL OWNED REPOSITORIES</text>
  <line x1="28" y1="49" x2="692" y2="49" stroke="#30363d"/>
  <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="6" fill="#252b33"/>
  <clipPath id="bar-clip"><rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="6"/></clipPath>
  <g clip-path="url(#bar-clip)">${segments}</g>
  ${items}
  <text x="28" y="204" class="meta">GITHUB LINGUIST BYTE SHARE · ${repositories.length} REPOSITORIES · UPDATED ${generatedAt}</text>
</svg>
`;

await import("node:fs/promises").then(({ writeFile, mkdir }) =>
  mkdir("assets", { recursive: true }).then(() =>
    writeFile("assets/top-languages.svg", svg, "utf8"),
  ),
);

console.log(`Generated language card from ${repositories.length} owned repositories.`);
