import assert from "node:assert/strict";
import { test } from "node:test";
import { createInbox } from "../index.mjs";

test("reads a code", async () => {
  const inbox = await createInbox();
  assert.match(inbox.address, /^[^@\s]+@[^@\s]+$/);
  await inbox.simulate("code");
  assert.equal(await inbox.waitForCode({ timeout: 30_000 }), "042069");
});
test("reads a link", async () => {
  const inbox = await createInbox();
  await inbox.simulate("link");
  assert.match(await inbox.waitForLink({ timeout: 30_000 }), /^https:\/\/app\.service\.example\//);
});
test("a second wait returns the second code, not the first again", async () => {
  const inbox = await createInbox();
  await inbox.simulate("code");
  const first = await inbox.waitForEmail({ timeout: 30_000 });
  await inbox.simulate("code");
  const second = await inbox.waitForEmail({ timeout: 30_000 });
  assert.notEqual(first.id, second.id);
});
test("filters by subject", async () => {
  const inbox = await createInbox();
  await inbox.simulate("code");
  await inbox.simulate("link");
  assert.equal((await inbox.waitForEmail({ timeout: 30_000, subject: /^Sign in/ })).subject, "Sign in to Service");
});
test("says so when nothing arrives", async () => {
  const inbox = await createInbox();
  await assert.rejects(inbox.waitForCode({ timeout: 2000 }), { code: "timeout" });
});
test("parallel inboxes get different addresses", async () => {
  const all = await Promise.all(Array.from({ length: 5 }, () => createInbox()));
  assert.equal(new Set(all.map((i) => i.address)).size, 5);
});
