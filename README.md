<p align="center">
  <a href="https://arrivamail.com"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" alt="ArrivaMail" width="300">
  </picture></a>
</p>

# arrivamail-test

Real email inboxes for automated tests. Your app sends a real email, and your test reads the sign-up code or link from it.

- Works with Playwright, Cypress, Vitest, Jest and pytest.
- No sign-up and no key to set. The first run opens a free account for you.
- A new, empty address for every test, so parallel tests never read each other's email.
- No dependencies. Node 18+ or Python 3.9+.

## JavaScript and TypeScript

```bash
npm install --save-dev github:ArrivaMail/arrivamail-test
```

### Playwright

```ts
import { expect, test } from "@playwright/test";
import { createInbox } from "arrivamail-test";

test("a new user can sign up", async ({ page }) => {
  test.setTimeout(90_000);
  const inbox = await createInbox();
  await page.goto("http://localhost:3000/signup");
  await page.getByLabel("Email").fill(inbox.address);
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Code").fill(await inbox.waitForCode());
  await expect(page.getByText("Welcome")).toBeVisible();
});
```

### Vitest and Jest

```ts
test("sends a confirmation link", async () => {
  const inbox = await createInbox();
  await signUp(inbox.address);
  const link = await inbox.waitForLink({ subject: "Confirm" });
  expect((await fetch(link)).ok).toBe(true);
}, 90_000);
```

### Cypress

```js
// cypress.config.js
import { defineConfig } from "cypress";
import { createInbox } from "arrivamail-test";

const inboxes = new Map();
export default defineConfig({
  e2e: {
    setupNodeEvents(on) {
      on("task", {
        async openInbox() {
          const inbox = await createInbox();
          inboxes.set(inbox.address, inbox);
          return inbox.address;
        },
        waitForCode: (address) => inboxes.get(address).waitForCode({ timeout: 50_000 }),
      });
    },
  },
});

// In a test
cy.task("openInbox").then((address) => {
  cy.get("[name=email]").type(address);
  cy.contains("button", "Sign up").click();
  cy.task("waitForCode", address).then((code) => cy.get("[name=code]").type(code));
});
```

## Python

```bash
pip install "arrivamail-test @ git+https://github.com/ArrivaMail/arrivamail-test#subdirectory=python"
```

```python
def test_sign_up(inbox):  # the inbox fixture comes with the package
    sign_up(inbox.address)
    assert confirm(inbox.wait_for_code())
```

## Command line

```bash
npx github:ArrivaMail/arrivamail-test code          # print an address, wait, print the code
npx github:ArrivaMail/arrivamail-test link --demo   # see it work with a sample email
```

## What you can call

| JavaScript | Python | What you get |
|---|---|---|
| `createInbox()` | `create_inbox()` or the `inbox` fixture | A new, empty address |
| `inbox.address` | `inbox.address` | The address, as text |
| `waitForCode(options)` | `wait_for_code(...)` | The next code, as text |
| `waitForLink(options)` | `wait_for_link(...)` | The next confirmation or sign-in link |
| `waitForEmail(options)` | `wait_for_email(...)` | The whole email: subject, sender, text and HTML |
| `simulate("code")` | `simulate("code")` | A sample email in this inbox, to try your test without sending |

Options: `timeout` (milliseconds in JavaScript, seconds in Python, default one minute), `subject`, and `from` (`sender` in Python). Subject and sender match part of the text or a regular expression.

If nothing arrives in time, the test fails with the address and the time it waited.

## Good to know

- **Your key.** The first run saves a key in `~/.arrivamail/test-key.json`, readable only by you. It lasts 7 days, and then the tool opens a new account.
- **On a build server**, [sign up free](https://api.arrivamail.com/console/signin) and set `ARRIVAMAIL_API_KEY` as a secret. New accounts without a key are limited to 5 an hour from one network, and build servers share networks. `simulate` works only on accounts the tool opened itself.
- **Speed.** You can open 10 new inboxes a minute with each key. Bigger test runs wait their turn.
- **Lifetime.** An inbox lasts 3 days on an account the tool opened.
- **Free plan.** 3,000 emails a month are included. [Prices](https://arrivamail.com/pricing).

## Contribute

Run `npm test`. The tests use the live service and need no key. Questions: support@arrivamail.com.

**ArrivaMail: Unlimited email addresses. Send unlimited emails. No daily limit. No monthly ceiling. Free sign-up.** [arrivamail.com](https://arrivamail.com)

MIT licence.
