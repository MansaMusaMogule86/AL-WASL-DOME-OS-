/**
 * One-command LOCAL development setup (Windows, macOS, Linux):
 *   1. checks Docker is running
 *   2. starts the local Supabase stack (applies supabase/migrations)
 *   3. gives the app's database role (app_server) a random local password
 *   4. writes .env.local (never committed; refuses to overwrite unless --force)
 *   5. loads DEMO data (organization, staff, facility layout) and prints the
 *      demo sign-in details once
 *
 *   pnpm local:setup [-- --force] [-- --no-demo]
 *
 * Local only: it never connects to a hosted project.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

const root = path.resolve(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2).filter((a) => a !== "--"));
const SUPABASE = "npx -y supabase@2.122.1";

function run(cmd: string, opts: { capture?: boolean; env?: Record<string, string | undefined> } = {}) {
  const r = spawnSync(cmd, {
    cwd: root,
    shell: true,
    encoding: "utf8",
    stdio: opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    env: { ...process.env, ...opts.env },
  });
  return { ok: r.status === 0, out: (r.stdout ?? "") as string, err: (r.stderr ?? "") as string };
}

function fail(message: string): never {
  console.error(`\n✘ ${message}\n`);
  process.exit(1);
}

console.log("AL WASL DOME OS — local setup\n");

// 1. Docker
if (!run("docker info", { capture: true }).ok) {
  fail(
    "Docker is not running. Install Docker Desktop (https://www.docker.com/products/docker-desktop/), start it, " +
      "wait until it says 'Engine running', then run `pnpm local:setup` again.",
  );
}
console.log("✔ Docker is running");

// 2. Supabase
const envPath = path.join(root, ".env.local");
if (existsSync(envPath) && !args.has("--force")) {
  fail(".env.local already exists. Re-run with `pnpm local:setup -- --force` to replace it.");
}
console.log("… starting local Supabase (first run downloads images; this can take several minutes)");
// Containers resuming after a Docker restart can report "not ready" briefly; retry.
let started = false;
for (let attempt = 1; attempt <= 6 && !started; attempt++) {
  started = run(`${SUPABASE} start`).ok;
  if (!started && attempt < 6) {
    console.log(`… Supabase not ready yet, retrying (${attempt}/5)`);
    await new Promise((r) => setTimeout(r, 10_000));
  }
}
if (!started) fail("`supabase start` failed — see the output above. Is Docker Desktop fully started?");
// A stack that was already running keeps its old schema: apply any migrations added since (e.g. after `git pull`).
if (!run(`${SUPABASE} migration up --local`).ok) fail("could not apply new database migrations — see the output above.");
console.log("✔ Database schema is up to date");

const status = run(`${SUPABASE} status -o env`, { capture: true });
if (!status.ok) fail(`could not read Supabase status:\n${status.err}`);
const vars = Object.fromEntries(
  status.out
    .split(/\r?\n/)
    .map((l) => /^([A-Z_]+)="?(.*?)"?$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[1]!, m[2]!]),
);
for (const k of ["API_URL", "ANON_KEY", "SERVICE_ROLE_KEY", "DB_URL"]) {
  if (!vars[k]) fail(`Supabase status did not include ${k}.`);
}
console.log(`✔ Supabase is running at ${vars.API_URL}`);

// 3. app_server login (local throwaway password)
const appPassword = randomBytes(24).toString("hex");
const admin = postgres(vars.DB_URL!, { max: 1, onnotice: () => {} });
try {
  await admin.unsafe(`alter role app_server login password '${appPassword}'`);
} catch (e) {
  fail(`could not configure the app database role: ${(e as Error).message}`);
} finally {
  await admin.end();
}
const dbUrl = new URL(vars.DB_URL!);
dbUrl.username = "app_server";
dbUrl.password = appPassword;
console.log("✔ App database role configured");

// 4. .env.local
writeFileSync(
  envPath,
  [
    "# Written by `pnpm local:setup` — LOCAL development only. Never commit this file.",
    `NEXT_PUBLIC_SUPABASE_URL=${vars.API_URL}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${vars.ANON_KEY}`,
    `DATABASE_URL=${dbUrl.toString()}`,
    "RATE_LIMIT_DISABLED=1",
    "",
  ].join("\n"),
);
console.log("✔ Wrote .env.local");

// 5. DEMO data
if (!args.has("--no-demo")) {
  const seed = run("pnpm -s seed:demo", {
    capture: true,
    env: {
      SUPABASE_URL: vars.API_URL,
      SUPABASE_SERVICE_ROLE_KEY: vars.SERVICE_ROLE_KEY,
      ADMIN_DATABASE_URL: vars.DB_URL,
      DEMO_RESET_PASSWORDS: "1", // re-runs print fresh local demo passwords
    },
  });
  if (!seed.ok) fail(`demo seed failed:\n${seed.err || seed.out}`);
  console.log(`✔ Demo data loaded\n\n${seed.out.trim()}`);
  console.log(
    "\nThese are LOCAL demo accounts. On first sign-in you will be asked to set up an authenticator app (two-factor).",
  );
}

console.log(`\nDone. Start the app with:  pnpm dev\nThen open:                 http://localhost:3000/en\n`);
