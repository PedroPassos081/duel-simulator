import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

if (process.env.VERCEL !== "1" && !process.env.DUEL_RESOURCE_SOURCE) process.exit(0);
const out = "resources/ocgcore/runtime";
mkdirSync(out, { recursive: true });

function checkout(name, commit) {
  if (process.env.DUEL_RESOURCE_SOURCE) return join(process.env.DUEL_RESOURCE_SOURCE, name);
  const dir = join("resources/ocgcore/build", name);
  mkdirSync(dir, { recursive: true });
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "inherit" });
  git("init", "-q");
  git("fetch", "--depth=1", "https://github.com/ProjectIgnis/" + name + ".git", commit);
  git("checkout", "--detach", commit);
  return dir;
}

const root = checkout("CardScripts", "6b150b8471fbd713ad786ee3d8c1384a471c45f1");
const db = checkout("BabelCDB", "8d60901db521eb4183ca72560c01a70a6386c98c");
const scripts = {};
for (const dir of ["", "official", "unofficial"]) {
  for (const name of readdirSync(join(root, dir))) {
    if (!name.endsWith(".lua")) continue;
    const text = readFileSync(join(root, dir, name), "utf8");
    scripts[name] ??= text;
    if (dir) scripts[dir + "/" + name] = text;
  }
}
if (!scripts["constant.lua"] || !scripts["utility.lua"]) throw Error("Scripts ausentes");
writeFileSync(join(out, "scripts.gz"), gzipSync(JSON.stringify(scripts)));
copyFileSync(join(db, "cards.cdb"), join(out, "cards.cdb"));

execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/test-duel-replay.ts"], { stdio: "inherit" });
