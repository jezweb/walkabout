#!/usr/bin/env node
/**
 * Mint a Playwright `storageState` from a token-gated test-signin endpoint, so
 * the headless recorders (record-demo.mjs / record-tour.mjs) and any
 * screenshot pipeline can drive an authenticated session with NO human OAuth
 * round-trip — and regenerate it on demand when the session expires.
 *
 * Use when the host app exposes a prod-gated test-signin endpoint (header token
 * + an allow-listed test email) that returns a session token in its JSON body.
 * That token is set as an httpOnly cookie in the storageState — which Playwright
 * CAN write, unlike in-page JS.
 *
 * Adapt the marked constants to the host app, then:
 *   TEST_SIGNIN_TOKEN=... node scripts/make-auth-state.mjs [--env prod|staging] [--role <role>]
 * Output: media/auth-state.json   (gitignore it — holds a live session cookie)
 *
 * Backdoor surface: only works where the test-signin token is set on the worker
 * and the email matches the app's allow-list. Keep that endpoint prod-gated.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

// ── Adapt these to the host app ────────────────────────────────────────────
const HOSTS = {
  prod: "your-app.example.com",
  staging: "your-app-staging.workers.dev",
};
const TEST_EMAIL = "ci+test@example.com";            // must match the endpoint's allow-list
const SIGNIN_PATH = "/api/test/signin";              // returns { session_token, cookie_name }
const TOKEN_HEADER = "X-Test-Signin-Token";
const COOKIE_NAME = "__Secure-better-auth.session_token"; // fallback if response omits cookie_name
const SUPPRESS_FIRST_RUN = { name: "app:tour", value: "done" }; // skip onboarding/tour offer in recordings; set null to disable
// ───────────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const envArg = (args[args.indexOf("--env") + 1] || "prod").toLowerCase();
const role = args[args.indexOf("--role") + 1] || undefined;
const host = HOSTS[envArg];
if (!host) throw new Error(`unknown --env ${envArg} (use ${Object.keys(HOSTS).join("|")})`);

const token = process.env.TEST_SIGNIN_TOKEN;
if (!token) throw new Error("TEST_SIGNIN_TOKEN env var required");

const res = await fetch(`https://${host}${SIGNIN_PATH}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", [TOKEN_HEADER]: token },
  body: JSON.stringify({ email: TEST_EMAIL, ...(role ? { role_id: role } : {}) }),
});
if (!res.ok) throw new Error(`test-signin ${res.status}: ${await res.text()}`);
const { session_token, cookie_name } = await res.json();
if (!session_token) throw new Error("no session_token in response");

const storageState = {
  cookies: [
    {
      name: cookie_name || COOKIE_NAME,
      value: session_token,
      domain: host,
      path: "/",
      expires: Math.floor(Date.now() / 1000) + 60 * 60 * 6, // 6h
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    },
  ],
  origins: SUPPRESS_FIRST_RUN
    ? [{ origin: `https://${host}`, localStorage: [SUPPRESS_FIRST_RUN] }]
    : [],
};

const outDir = path.join(ROOT, "media");
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, "auth-state.json");
fs.writeFileSync(out, JSON.stringify(storageState, null, 2));
console.log(`wrote ${out} (env=${envArg}, host=${host}${role ? `, role=${role}` : ""})`);
