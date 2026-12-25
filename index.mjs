// arrivamail-test: real inboxes for automated tests. No dependencies. Node 18+.
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const API = () => (process.env.ARRIVAMAIL_BASE_URL ?? "https://api.arrivamail.com").replace(/\/+$/, "");
const KEY_FILE = () => process.env.ARRIVAMAIL_TEST_KEY_FILE ?? join(homedir(), ".arrivamail", "test-key.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ArrivaMailTestError extends Error {
  constructor(message, { code = null, status = null, nextAction = null } = {}) {
    super(nextAction ? `${message} ${nextAction}` : message);
    this.name = "ArrivaMailTestError";
    this.code = code;
    this.status = status;
    this.nextAction = nextAction;
  }
}

async function call(method, path, { key, body } = {}) {
  const headers = {};
  if (key) headers.authorization = `Bearer ${key}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  let res;
  try {
    res = await fetch(API() + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (cause) {
    throw new ArrivaMailTestError(`Could not reach ${API()}: ${cause.cause?.message ?? cause.message}.`, { code: "network" });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error ?? {};
    const next = typeof e.next_action === "string" ? e.next_action : null;
    throw new ArrivaMailTestError(e.message ?? `HTTP ${res.status}`, { code: e.code ?? null, status: res.status, nextAction: next });
  }
  return json;
}

async function readSavedKey() {
  try {
    const saved = JSON.parse(await readFile(KEY_FILE(), "utf8"));
    // One hour of slack, so a long test run never starts on a key about to end.
    if (saved.base === API() && Date.parse(saved.expires_at) > Date.now() + 3600_000) return saved.api_key;
  } catch { /* no saved key yet */ }
  return null;
}

// Test runners start many processes at once. A lock directory makes sure they
// share one free account instead of opening one each.
async function provisionOnce() {
  const file = KEY_FILE();
  const lock = `${file}.lock`;
  await mkdir(dirname(file), { recursive: true });
  for (let i = 0; i < 150; i++) {
    const saved = await readSavedKey();
    if (saved) return saved;
    try {
      await mkdir(lock);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const age = await stat(lock).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > 30_000) await rm(lock, { recursive: true, force: true });
      await sleep(200);
      continue;
    }
    try {
      const again = await readSavedKey();
      if (again) return again;
      const made = await call("POST", "/v1/sandbox/provision", { body: { source: "arrivamail-test", name: "arrivamail-test" } });
      await writeFile(file, JSON.stringify({ base: API(), api_key: made.api_key, expires_at: made.expires_at, claim_url: made.claim_url }), { mode: 0o600 });
      return made.api_key;
    } finally {
      await rm(lock, { recursive: true, force: true });
    }
  }
  throw new ArrivaMailTestError("Timed out waiting for another process to open the free test account.", { code: "lock_timeout" });
}

let keyPromise = null;
async function getKey(explicit) {
  if (explicit) return explicit;
  if (process.env.ARRIVAMAIL_API_KEY) return process.env.ARRIVAMAIL_API_KEY;
  keyPromise ??= provisionOnce().catch((e) => { keyPromise = null; throw e; });
  return keyPromise;
}

// The service allows 10 new inboxes a minute for each key. A big test run waits
// its turn here instead of failing.
async function openInbox(key) {
  const deadline = Date.now() + 130_000;
  for (;;) {
    try {
      return await call("POST", "/v1/inboxes", { key, body: {} });
    } catch (e) {
      if (e.status !== 429 || Date.now() > deadline) throw e;
      await sleep(5000);
    }
  }
}

const matches = (want, value) =>
  want === undefined ? true : want instanceof RegExp ? want.test(value ?? "") : (value ?? "").toLowerCase().includes(String(want).toLowerCase());

export class TestInbox {
  #key; #start; #cursors = {};
  constructor(key, inbox) {
    this.#key = key;
    this.#start = inbox.created_at;
    this.id = inbox.id;
    this.address = inbox.address;
  }

  async #wait(kind, { timeout = 60_000, subject, from } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 0) {
        const what = kind === "message" ? "email" : kind;
        throw new ArrivaMailTestError(`No ${what} reached ${this.address} within ${timeout / 1000} seconds.`, { code: "timeout" });
      }
      const since = this.#cursors[kind] ?? this.#start;
      const q = new URLSearchParams({ for: kind, since, timeout: String(Math.min(left, 60)) });
      const r = await call("GET", `/v1/inboxes/${this.id}/wait?${q}`, { key: this.#key }).catch((e) => {
        if (e.status !== 429) throw e; // Too many tests waiting at once: try again shortly.
        return null;
      });
      if (!r) { await sleep(1000); continue; }
      if (r.status !== "matched") continue; // Keep the old cursor: nothing was read.
      this.#cursors[kind] = r.cursor;
      const m = r.message;
      if (matches(subject, m.subject) && matches(from, m.from?.address)) return m;
    }
  }

  /** The next email, with subject, from, text and html. */
  async waitForEmail(options) {
    const m = await this.#wait("message", options);
    return { id: m.id, subject: m.subject, from: m.from?.address ?? null, to: m.to, text: m.text ?? "", html: m.html_sanitised ?? null, receivedAt: m.received_at, raw: m };
  }

  /** The next sign-up or sign-in code, as a string. */
  async waitForCode(options) {
    const m = await this.#wait("code", options);
    return m.extracted.codes[0].value;
  }

  /** The next confirmation or sign-in link, as a string. */
  async waitForLink(options) {
    const m = await this.#wait("link", options);
    return (m.extracted.magic_links?.[0] ?? m.extracted.links[0]).url;
  }

  /** Puts a sample email in this inbox: "code", "link", "invoice", "tracking" or "calendar". Free test accounts only. */
  async simulate(scenario = "code") {
    await call("POST", `/v1/sandbox/inboxes/${this.id}/simulate`, { key: this.#key, body: { scenario } });
  }
}

/** Opens a new, empty, real email address. */
export async function createInbox({ apiKey } = {}) {
  const key = await getKey(apiKey);
  return new TestInbox(key, await openInbox(key));
}
export default createInbox;
