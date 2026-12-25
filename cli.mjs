#!/usr/bin/env node
import { createInbox } from "./index.mjs";
const [cmd, ...rest] = process.argv.slice(2);
const kind = { code: "waitForCode", link: "waitForLink", email: "waitForEmail" }[cmd];
if (!kind) {
  console.log(`Real inboxes for automated tests.

  arrivamail-test code    open an address, wait for a code, print it
  arrivamail-test link    open an address, wait for a link, print it
  arrivamail-test email   open an address, wait for an email, print it as JSON

  --timeout 120           seconds to wait (default 120)
  --demo                  deliver a sample email, to see it work

The address is printed on stderr and the result on stdout.`);
  process.exit(cmd && !/^(-h|--help|help)$/.test(cmd) ? 2 : 0);
}
const t = rest.indexOf("--timeout");
const seconds = t >= 0 ? Number(rest[t + 1]) : 120;
if (!(seconds > 0)) { console.error("--timeout needs a number of seconds."); process.exit(2); }
try {
  const inbox = await createInbox();
  console.error(`Send to: ${inbox.address}`);
  if (rest.includes("--demo")) await inbox.simulate(cmd === "link" ? "link" : "code");
  const got = await inbox[kind]({ timeout: seconds * 1000 });
  if (cmd === "email") { delete got.raw; console.log(JSON.stringify(got, null, 2)); } else console.log(got);
} catch (e) { console.error(e.message); process.exit(1); }
