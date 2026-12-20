import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const baseURL = "http://127.0.0.1:3012";
test.use({
  baseURL,
  viewport: { width: 390, height: 844 },
  launchOptions: {
    channel: process.platform === "win32" ? "msedge" : undefined,
  },
});
test("mobile onboarding, privacy, matching, chat and independent optional badges", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const admin = createClient(
    "http://127.0.0.1:54321",
    process.env.LOCAL_SERVICE_ROLE!,
  ).auth.admin;
  const ids: string[] = [],
    pages: Page[] = [],
    name = "PrivateBranch" + randomUUID().replaceAll("-", "");
  const leaks: string[] = [];
  const calls: Promise<void>[] = [];
  async function api(p: Page, op: string, data?: unknown) {
    const result = await p.request.post(baseURL + "/api/member", {
      data: { op, data },
      headers: { Origin: baseURL },
    });
    const text = await result.text();
    expect(text.includes(name)).toBeFalsy();
    return { status: result.status(), ...JSON.parse(text) };
  }
  const btn = (p: Page, n: string) =>
    p.getByRole("button", { name: n, exact: true });
  async function account(i: number) {
    const email = "member" + randomUUID() + "@example.test",
      password = randomUUID() + "Aa!";
    const r = await admin.createUser({
      email,
      password,
      email_confirm: true,
      phone: "1416555" + String(1000 + Math.floor(Math.random() * 8900)),
      phone_confirm: true,
    });
    if (r.error) throw r.error;
    ids.push(r.data.user!.id);
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(6500);
    pages.push(page);
    page.on("response", (res) => {
      if (
        res.url().includes("/api/") &&
        res.headers()["content-type"]?.includes("json")
      )
        calls.push(
          res
            .text()
            .then((t) => {
              if (t.toLowerCase().includes(name.toLowerCase()))
                leaks.push("response");
            })
            .catch(() => {}),
        );
    });
    page.on("console", (msg) => {
      if (msg.text().toLowerCase().includes(name.toLowerCase()))
        leaks.push("console");
    });
    await page.goto("/");
    await page.getByLabel("Email address").fill(email);
    await page.locator("[name=password]").fill(password);
    await btn(page, "Log in").click();
    await expect(page.getByText("No matches yet")).toBeVisible();
    await page.goto("/onboarding");
    await expect(page.getByLabel("First name")).toBeVisible();
    const draft = {
      name: ["Ada", "Chidi", "Tolu", "Grace"][i],
      dob: "1996-01-12",
      gender: "Woman",
      orientation: "Straight",
      denomination: "Anglican",
      intents: ["Dating"],
      interests: ["Reading"],
      prompts: [
        { question: "My ideal Sunday…", answer: "Brunch with friends" },
      ],
      city: "Toronto",
      hide: i !== 1,
      church: i < 2 ? name : "Other" + randomUUID(),
      photos: [] as string[],
    };
    expect((await api(page, "browse")).status).toBe(403);
    if (i === 0) {
      const next = () => btn(page, "Continue").click();
      await page.getByLabel("First name").fill("Ada");
      await page.getByLabel("Date of birth").fill("2015-01-01");
      await page.getByLabel("Gender").selectOption("Woman");
      await page.getByLabel("Orientation").selectOption("Straight");
      await next();
      await expect(page.getByText(/valid birth date/)).toBeVisible();
      await page.getByLabel("Date of birth").fill(draft.dob);
      await next();
      await btn(page, "Anglican").click();
      if (process.env.CAPTURE_MOBILE)
        await page.screenshot({ path: "../work/faith.png", fullPage: true });
      await page.getByLabel(/Private congregation/).fill(name);
      await next();
      await btn(page, "Dating").click();
      await next();
      await btn(page, "Reading").click();
      await next();
      await next();
      await expect(page.getByText("Add two photos to continue.")).toBeVisible();
      for (let n = 1; n <= 2; n++) {
        await btn(page, "Add sample illustration").click();
        await expect(page.locator(".gallery img")).toHaveCount(n);
      }
      await btn(page, "Move photo 2 earlier").click();
      await next();
      await page.getByLabel("Your answer").fill("Brunch with friends");
      await next();
      await page.getByRole("combobox").selectOption("Toronto");
      await next();
      await expect(page.getByLabel("Hide from my church")).toBeChecked();
      await btn(page, "Save profile").click();
      await expect(page.getByText("Build trust your way")).toBeVisible();
      if (process.env.CAPTURE_MOBILE)
        await page.screenshot({ path: "../work/badges.png", fullPage: true });
      await page.getByText(/Continue without more checks/).click();
      await expect(
        page.getByRole("heading", { name: "Discover" }),
      ).toBeVisible();
    } else {
      for (let n = 0; n < 2; n++) {
        const resp = await page.request.post(baseURL + "/api/member", {
          multipart: { demo: "illustration", x: ".5", y: ".5", zoom: "0" },
          headers: { Origin: baseURL },
        });
        const media = await resp.json();
        expect(media.id).toBeTruthy();
        draft.photos.push(media.id);
      }
      if (i === 1)
        for (const override of [
          { photos: [] },
          { dob: "2018-01-01" },
          { intents: [] },
          { prompts: [] },
          { denomination: "" },
        ])
          expect(
            (await api(page, "save", { ...draft, ...override })).status,
          ).toBe(400);
      expect((await api(page, "save", draft)).ok).toBe(true);
    }
    return page;
  }
  try {
    const a = await account(0),
      b = await account(1),
      c = await account(2),
      d = await account(3);
    const find = async (p: Page, n: string) =>
      (await api(p, "browse")).cards.find(
        (r: { name: string }) => r.name === n,
      );
    expect(await find(a, "Chidi")).toBeUndefined();
    expect(await find(b, "Ada")).toBeUndefined();
    const ada = (await find(c, "Ada")).id,
      tolu = (await find(a, "Tolu")).id;
    expect((await api(b, "like", { target: ada })).matched).toBeUndefined();
    expect((await api(a, "like", { target: tolu })).matched).toBe(false);
    expect((await api(c, "like", { target: ada })).matched).toBe(true);
    expect(
      (await api(a, "chat", { target: tolu, message: "Good afternoon" }))
        .messages[0].mine,
    ).toBe(true);
    expect((await api(c, "chat", { target: ada })).messages[0].text).toBe(
      "Good afternoon",
    );
    const badges = async (p: Page) =>
      (await (await p.request.get(baseURL + "/api/member")).json()).badges;
    expect(await badges(a)).toEqual([]);
    expect(await badges(c)).toEqual([]);
    expect((await api(c, "verify", "selfie")).ok).toBeTruthy();
    expect(await badges(c)).toEqual(["Real Person"]);
    expect((await api(d, "verify", "id")).ok).toBeTruthy();
    expect(await badges(d)).toEqual(["ID Verified"]);
    const token = (await api(b, "demo")).code;
    await api(b, "redeem", token);
    expect(await badges(b)).toEqual(["Community Vouched"]);
    expect((await api(a, "redeem", token)).ok).toBeFalsy();
    const invite = (await api(a, "invite")).code;
    await api(c, "redeem", invite);
    await api(c, "redeem", invite);
    expect(await badges(a)).toEqual([]);
    await api(d, "redeem", invite);
    expect(await badges(a)).toEqual(["Community Vouched"]);
    await api(a, "privacy", { hide: false });
    expect(await find(b, "Ada")).toBeTruthy();
    await api(a, "block", { target: tolu });
    expect(await find(c, "Ada")).toBeUndefined();
    await Promise.all(calls);
    expect(leaks).toEqual([]);
  } finally {
    for (const p of pages) await p.close();
    const db = new PrismaClient({
      datasourceUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    });
    await db.user.updateMany({
      where: { authId: { in: ids } },
      data: { status: "test-retired" },
    });
    await db.$disconnect();
    for (const id of ids) await admin.deleteUser(id);
  }
});
