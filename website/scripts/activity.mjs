// Writes src/data/activity.json from the repository history: lines added and removed per day, and stable releases.
// npm run dev and npm run build run it first, so the chart reflects the checkout's full history and tags.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

// Generated and vendored files would drown the signal of hand-written changes.
const ignored = [/package-lock\.json$/, /\.(png|jpg|jpeg|gif|webp|ico|icns|woff2?|ttf|otf)$/, /(^|\/)dist\//, /\.snap$/];

const days = new Map();
let day = "";
let commits = 0;
for (const line of git("log", "--numstat", "--format=@%ad", "--date=short", "--no-merges").split("\n")) {
  if (line.startsWith("@")) {
    day = line.slice(1);
    commits++;
    const entry = days.get(day) ?? { add: 0, del: 0, commits: 0 };
    entry.commits++;
    days.set(day, entry);
    continue;
  }
  const [add, del, path] = line.split("\t");
  if (!path || add === "-" || ignored.some(re => re.test(path))) continue;
  const entry = days.get(day);
  entry.add += Number(add);
  entry.del += Number(del);
}

const sorted = [...days.keys()].sort();
const series = [];
for (let d = new Date(sorted[0] + "T00:00:00Z"); d <= new Date(sorted.at(-1) + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
  const key = d.toISOString().slice(0, 10);
  const entry = days.get(key) ?? { add: 0, del: 0, commits: 0 };
  series.push([key, entry.add, entry.del, entry.commits]);
}

const releases = git("for-each-ref", "--sort=creatordate", "--format=%(refname:short) %(creatordate:short)", "refs/tags")
  .trim()
  .split("\n")
  .map(line => line.split(" "))
  .filter(([tag]) => /^v\d+\.\d+\.\d+$/.test(tag))
  .map(([tag, date]) => ({ tag, date }));

const out = join(root, "src/data/activity.json");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ generated: sorted.at(-1), commits, days: series, releases }) + "\n");
console.log(`${series.length} days, ${commits} commits, ${releases.length} releases -> src/data/activity.json`);
