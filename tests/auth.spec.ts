import { test, expect } from "@playwright/test";
test.use({
  baseURL: "http://127.0.0.1:3012",
  launchOptions: {
    channel: process.platform === "win32" ? "msedge" : undefined,
  },
});
test("local signup, email link, SMS confirmation, login and logout", async ({
  page,
  request,
}) => {
  test.setTimeout(60000);
  const email = "pilot" + Date.now() + "@example.test",
    password = "Local!" + crypto.randomUUID();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  async function fill() {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
  }
  await page.goto("/?mode=signup");
  await fill();
  await page.getByRole("checkbox").check();
  await click("Create account");
  await expect(page.getByText(/Check your email/)).toBeVisible();
  const inbox = "http://127.0.0.1:54324/api/v1";
  const list = await (await request.get(inbox + "/messages")).json();
  const id = list.messages.find(
    (m: { To: { Address: string }[] }) => m.To[0].Address === email,
  ).ID;
  const mail = await (await request.get(inbox + "/message/" + id)).json();
  const link = mail.HTML.match(/href="([^"]+verify[^"]+)"/)[1].replaceAll(
    "&amp;",
    "&",
  );
  expect(new URL(link).hostname).toBe("127.0.0.1");
  await page.goto(link);
  await expect(page.getByText("Confirm your phone")).toBeVisible();
  await page.locator("[name=phone]").fill("+14165550124");
  await click("Send code");
  await expect(page.getByText("Enter your SMS code")).toBeVisible();
  await page.locator("[name=phone]").fill("+14165550124");
  await page.getByLabel("Six-digit code").fill("123456");
  await click("Verify code");
  await expect(page.getByText("No matches yet")).toBeVisible();
  await click("Log out");
  await expect(page.getByText("Welcome back")).toBeVisible();
  await fill();
  await click("Log in");
  await expect(page.getByText("No matches yet")).toBeVisible();
  await click("Log out");
  await expect(page.getByText("Welcome back")).toBeVisible();
});
