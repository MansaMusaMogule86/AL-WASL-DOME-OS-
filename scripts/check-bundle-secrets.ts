/**
 * AC6: no server secrets in client bundles. Scans .next/static (everything
 * shipped to browsers) for secret-shaped strings and for the literal values of
 * server-only environment variables present at build time. Exit 1 on findings.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..", ".next", "static");

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(js|css|json|txt|html|map)$/.test(name)) yield p;
  }
}

const SERVER_ONLY_ENV = [
  "DATABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "UPSTASH_REDIS_REST_TOKEN",
  "AI_API_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "WHATSAPP_ACCESS_TOKEN",
  "SENTRY_AUTH_TOKEN",
  "ADMIN_DATABASE_URL",
];

const patterns: [string, RegExp][] = [
  ["postgres connection string", /postgres(?:ql)?:\/\/[^\s"'`]+:[^\s"'`]+@/i],
  ["service_role JWT claim", /"role"\s*:\s*"service_role"/],
  ["service-role env name", /SUPABASE_SERVICE_ROLE_KEY/],
  ["app_server role password", /app_server:[^@\s"']+@/],
  ["OpenRouter API key", /sk-or-v1-[A-Za-z0-9]{20,}/],
  ["Stripe secret key", /\b(sk|rk)_(test|live)_[A-Za-z0-9]{16,}/],
  ["Stripe webhook secret", /whsec_[A-Za-z0-9]{16,}/],
  ["Resend API key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  ["private key block", /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/],
];

let files = 0;
const findings: string[] = [];
try {
  statSync(root);
} catch {
  console.error(`No build output at ${root}. Run \`pnpm build\` first.`);
  process.exit(1);
}

const secretValues = SERVER_ONLY_ENV.map((k) => [k, process.env[k]] as const).filter(
  (e): e is readonly [string, string] => typeof e[1] === "string" && e[1].length >= 8,
);

for (const file of walk(root)) {
  files++;
  const text = readFileSync(file, "utf8");
  for (const [label, re] of patterns) if (re.test(text)) findings.push(`${label}: ${path.relative(root, file)}`);
  for (const [name, value] of secretValues) {
    if (text.includes(value)) findings.push(`value of ${name}: ${path.relative(root, file)}`);
  }
}

if (findings.length) {
  console.error(findings.join("\n"));
  process.exit(1);
}
console.log(
  `bundle secrets OK: scanned ${files} client files; ${secretValues.length} server env value(s) checked: ` +
    (secretValues.map(([k]) => k).join(", ") || "none set"),
);
