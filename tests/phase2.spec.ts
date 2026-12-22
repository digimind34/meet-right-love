import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const baseURL = "http://127.0.0.1:3012";
test.use({
  baseURL,
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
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
  let ada = "",
    chidi = "",
    tolu = "",
    grace = "";
  async function api(p: Page, op: string, data?: unknown) {
    const result = await p.request.post(baseURL + "/api/member", {
      data: { op, data },
      headers: { Origin: baseURL },
    });
    const text = await result.text();
    expect(text.includes(name)).toBeFalsy();
    return { status: result.status(), ...JSON.parse(text) };
  }
  const btn = (p: Page, n: string | RegExp) =>
    p.getByRole("button", { name: n, exact: true });
  const axe = async (p: Page, label: string) => {
    const result = await new AxeBuilder({ page: p })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map(
        (v) =>
          `${label}: ${v.id} ${v.nodes.map((n) => n.target.join(",")).join("; ")}`,
      ),
    ).toEqual([]);
  };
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
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { "x-vercel-forwarded-for": `192.0.2.${i + 1}` },
    });
    const page = await context.newPage();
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
    await axe(page, "onboarding");
    const draft = {
      acceptTerms: true,
      name: ["Ada", "Chidi", "Tolu", "Grace"][i],
      dob: "1996-01-12",
      gender: "Woman",
      orientation: "Straight",
      denomination: "Anglican",
      intents: ["Dating", "Open to relocate"],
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
      await btn(page, "Open to relocate").click();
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
      await axe(page, "discovery");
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
    const db = new PrismaClient({
      datasourceUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    });
    try {
      const owners = await db.user.findMany({
        where: { authId: { in: ids } },
        select: { id: true, authId: true },
      });
      const owner = Object.fromEntries(owners.map((u) => [u.authId, u.id]));
      ada = owner[ids[0]];
      chidi = owner[ids[1]];
      tolu = owner[ids[2]];
      grace = owner[ids[3]];
      expect(
        (await api(a, "browse")).cards.some(
          (r: { id: string }) => r.id === chidi,
        ),
      ).toBe(false);
      expect(
        (await api(b, "browse")).cards.some(
          (r: { id: string }) => r.id === ada,
        ),
      ).toBe(false);
      expect((await api(b, "like", { target: ada })).matched).toBeUndefined();
      const filters = { denomination: "Anglican", intent: "Open to relocate" };
      await db.boost.create({
        data: {
          userId: chidi,
          credits: 1,
          start: new Date(Date.now() - 60000),
          end: new Date(Date.now() + 600000),
        },
      });
      const list = await api(a, "browse", filters);
      expect(list.cards.map((r: { id: string }) => r.id)).not.toContain(chidi);
      expect(list.cards.find((r: { id: string }) => r.id === tolu).score).toBe(
        100,
      );
      for (const f of [
        { ...filters, denomination: "CCC" },
        { ...filters, intent: "Courtship toward marriage" },
      ]) {
        expect(
          (await api(a, "browse", f)).cards.map((r: { id: string }) => r.id),
        ).not.toContain(tolu);
      }
      const first = await api(a, "browse", { ...filters, size: 1 });
      const second = await api(a, "browse", {
        ...filters,
        size: 1,
        cursor: first.cursor,
      });
      expect(second.cards[0].id).not.toBe(first.cards[0].id);
      await a.goto("/community");
      await expect(a.getByText("How compatibility works")).toBeVisible();
      await axe(a, "community");
      await a.goto("/discover");
      await a.getByText("Filter profiles").click();
      await a.locator("select[name=denomination]").selectOption("Anglican");
      await a.locator("select[name=intent]").selectOption("Open to relocate");
      await btn(a, "Apply filters").click();
      await expect(a.locator(".fit b")).toHaveText("100 / 100");
      await expect(a.locator(".goals")).toContainText("Open to relocate");
      await a.goto("/community");
      const others = await db.user.findMany({
        where: { id: { notIn: [ada, tolu, grace, chidi] } },
        take: 29,
      });
      expect(others.length).toBe(29);
      await db.like.createMany({
        data: others
          .slice(0, 25)
          .map((x) => ({ actorId: grace, targetId: x.id, decision: "like" })),
      });
      expect((await api(d, "like", { target: ada })).status).toBe(429);
      await db.subscription.create({
        data: {
          userId: grace,
          providerRef: randomUUID(),
          plan: "premium",
          state: "active",
          validUntil: new Date(Date.now() + 3600000),
        },
      });
      expect((await api(d, "like", { target: ada })).matched).toBe(false);
      await db.like.createMany({
        data: others
          .slice(25)
          .map((x) => ({ actorId: grace, targetId: x.id, decision: "like" })),
      });
      expect((await api(d, "like", { target: tolu })).status).toBe(429);
      expect(
        (await api(d, "request", { target: chidi, message: "Hello there" })).ok,
      ).toBe(true);
      expect((await api(b, "acceptRequest", { target: grace })).matched).toBe(
        true,
      );
      expect((await api(b, "unmatch", { target: grace })).ok).toBe(true);
      expect(
        (await api(d, "chat", { target: chidi })).messages,
      ).toBeUndefined();
    } finally {
      await db.$disconnect();
    }
    const accountOp = (p: Page, data: object, method = "POST") =>
      p.request.fetch(baseURL + "/api/account", {
        method,
        headers: { Origin: baseURL, "x-confirm": "DELETE" },
        data,
      });
    const state = async (p: Page) =>
      (await p.request.get(baseURL + "/api/account")).json();
    const buy = (p: Page, item: string) =>
      accountOp(p, { op: "billing", action: "simulate", item });
    expect((await state(a)).rights.tier).toBe("free");
    expect((await api(a, "incoming")).error).toBeTruthy();
    expect((await api(a, "browse", { distance: 17 })).error).toBeTruthy();
    expect((await api(a, "rewind")).error).toBeTruthy();
    expect((await accountOp(a, { op: "boost" })).status()).toBe(403);
    expect((await buy(a, "plus")).ok()).toBe(true);
    expect((await api(a, "incoming")).cards).toBeDefined();
    expect(
      (await api(a, "request", { target: tolu, message: "Hello there" })).error,
    ).toBeTruthy();
    expect(
      (await api(a, "browse", { denominations: ["Anglican", "Other"] })).error,
    ).toBeTruthy();
    expect((await accountOp(a, { op: "billing", action: "cancel" })).ok()).toBe(
      true,
    );
    expect((await state(a)).rights.tier).toBe("plus");
    await db.purchase.updateMany({
      where: { userId: ada },
      data: { until: new Date(0) },
    });
    expect((await state(a)).rights.tier).toBe("free");
    expect((await buy(a, "premium")).ok()).toBe(true);
    expect(
      (
        await api(a, "browse", {
          denominations: ["Anglican", "Other"],
          distance: 17,
        })
      ).cards,
    ).toBeDefined();
    expect((await state(a)).credits).toBe(1);
    expect((await accountOp(a, { op: "boost" })).ok()).toBe(true);
    expect((await state(a)).credits).toBe(0);
    expect((await buy(a, "boost")).ok()).toBe(true);
    expect((await state(a)).credits).toBe(1);
    await db.$disconnect();
    const likes = await Promise.all([
      api(a, "like", { target: tolu }),
      api(c, "like", { target: ada }),
    ]);
    expect(likes.map((x) => x.matched).sort()).toEqual([false, true]);
    expect(
      (await api(a, "inbox")).cards.filter(
        (x: { id: string }) => x.id === tolu,
      ),
    ).toHaveLength(1);
    expect((await api(a, "openers", { target: tolu })).openers).toHaveLength(3);
    expect(
      (await api(a, "chat", { target: tolu, message: "Good afternoon" }))
        .messages[0].mine,
    ).toBe(true);
    expect((await api(c, "chat", { target: ada })).messages[0].text).toBe(
      "Good afternoon",
    );
    await a.goto("/discover");
    await btn(a, "Inbox").click();
    await btn(a, /Chat/).click();
    await expect(a.getByLabel("Message")).toBeVisible();
    await axe(a, "chat");
    await a.goto("/admin");
    await axe(a, "admin dashboard");
    const media = await (
      await a.request.post(baseURL + "/api/member", {
        multipart: {
          purpose: "chat",
          demo: "illustration",
          x: ".5",
          y: ".5",
          zoom: "0",
        },
        headers: { Origin: baseURL },
      })
    ).json();
    expect(media.id).toBeTruthy();
    expect(
      (await api(a, "chat", { target: tolu, image: media.id })).messages.at(-1)
        .image,
    ).toBe(media.id);
    const signed = (await api(c, "chat", { target: ada })).messages.at(
      -1,
    ).imageUrl;
    expect(
      (
        await c.request.get(baseURL + "/api/member?attachment=" + media.id)
      ).ok(),
    ).toBe(false);
    expect((await a.request.get(baseURL + signed)).ok()).toBe(false);
    const attachment = () => c.request.get(baseURL + signed);
    expect((await attachment()).ok()).toBe(true);
    expect(
      (
        await accountOp(a, {
          op: "billing",
          action: "simulate",
          item: "gift",
          target: tolu,
        })
      ).ok(),
    ).toBe(true);
    expect((await state(c)).rights.tier).toBe("plus");
    expect(
      (await api(a, "chat", { target: tolu, message: "Please send me money" }))
        .error,
    ).toBeTruthy();
    const badges = async (p: Page) =>
      (await (await p.request.get(baseURL + "/api/member")).json()).badges;
    expect(await badges(a)).toEqual([]);
    expect(await badges(c)).toEqual([]);
    expect((await api(c, "verify", "selfie")).ok).toBeTruthy();
    expect(await badges(c)).toEqual(["Real Person"]);
    expect(
      (await api(a, "call", { target: tolu, action: "invite" })).error,
    ).toContain("badge");
    expect(
      (await api(c, "call", { target: ada, action: "invite" })).ringing,
    ).toBe(true);
    expect(
      (await api(a, "call", { target: tolu, action: "accept" })).token,
    ).toBeTruthy();
    expect(
      (await api(c, "call", { target: ada, action: "join" })).token,
    ).toBeTruthy();
    expect((await api(a, "call", { target: tolu, action: "end" })).ended).toBe(
      true,
    );
    if (process.env.TEST_VIDEO) {
      for (const p of [a, c]) {
        await p.goto("/discover");
        await btn(p, "Inbox").click();
        await p.getByRole("button", { name: /^Chat/ }).first().click();
        await p.getByText("Good afternoon", { exact: true }).waitFor();
      }
      await btn(c, "Invite to video").click();
      await btn(a, "Accept video").click({ timeout: 15000 });
      await btn(c, "Join video").click({ timeout: 15000 });
      for (const p of [a, c])
        await expect(p.locator(".stage video")).toHaveCount(2, {
          timeout: 25000,
        });
      await btn(c, "End call").click();
      await expect(a.locator(".stage video")).toHaveCount(0, {
        timeout: 10000,
      });
    }
    const date = {
      contacts: ["test@example.test"],
      time: new Date(Date.now() + 3600000).toISOString(),
      venue: "Public library",
    };
    expect((await api(a, "share", { target: tolu, ...date })).error).toContain(
      "badge",
    );
    const link = (await api(c, "share", { target: ada, ...date })).links[0];
    const reveal = () =>
      a.request.post(baseURL + "/api/date", {
        headers: { Origin: baseURL },
        data: { token: new URL(link.url).hash.slice(1) },
      });
    expect((await (await reveal()).json()).venue).toBe(date.venue);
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
    const visible = (await api(b, "browse")).cards.find(
      (r: { id: string }) => r.id === ada,
    );
    expect(visible).toBeTruthy();
    const photo = () =>
      b.request.get(baseURL + visible.photoLinks[visible.photos[0]]);
    expect((await photo()).ok()).toBe(true);
    expect((await api(b, "like", { target: ada })).matched).toBe(false);
    await api(a, "privacy", { hide: true });
    expect((await photo()).ok()).toBe(false);
    expect((await api(a, "like", { target: chidi })).matched).toBeUndefined();
    expect(
      (await api(a, "inbox")).cards.some((p: { id: string }) => p.id === chidi),
    ).toBe(false);
    await api(a, "privacy", { hide: false });
    expect((await api(a, "like", { target: chidi })).matched).toBe(true);
    const suggestions = await api(a, "openers", { target: chidi });
    expect(suggestions.source).toBe("Prompt suggestions");
    expect(suggestions.openers).toHaveLength(3);
    expect(suggestions.openers[0]).toContain("Brunch with friends");
    const edited = suggestions.openers[0] + " Any favourites?";
    await api(a, "chat", { target: chidi, message: edited, opener: 0 });
    expect(
      (await api(b, "chat", { target: ada, message: "Yes, Sunday brunch!" }))
        .messages[0].text,
    ).toBe(edited);
    try {
      expect(
        await db.interaction.count({
          where: {
            actorId: ada,
            targetId: chidi,
            kind: { startsWith: "reply:" },
          },
        }),
      ).toBe(1);
    } finally {
      await db.$disconnect();
    }
    await api(b, "privacy", { hide: true });
    expect((await api(a, "chat", { target: chidi })).messages).toBeUndefined();
    expect(
      (await api(a, "inbox")).cards.some((p: { id: string }) => p.id === chidi),
    ).toBe(false);
    expect((await api(a, "block", { target: tolu })).ok).toBeTruthy();
    expect((await attachment()).ok()).toBe(false);
    expect((await reveal()).status()).toBe(503);
    expect((await api(c, "chat", { target: ada })).messages).toBeUndefined();
    expect(
      (await api(b, "report", { target: ada, reason: "Other" })).ok,
    ).toBeTruthy();
    expect(
      (await api(c, "browse")).cards.some((r: { id: string }) => r.id === ada),
    ).toBe(false);
    await Promise.all(calls);
    const exported = await accountOp(a, {}, "PUT");
    expect(exported.status()).toBe(200);
    const snapshot = await exported.json();
    expect(
      snapshot.photos.map((p: { purpose: string }) => p.purpose).sort(),
    ).toEqual(["chat", "profile", "profile"]);
    expect(JSON.stringify(snapshot)).not.toContain(name);
    expect(
      (
        await a.request.post(baseURL + "/api/admin", {
          headers: { Origin: baseURL },
          data: { op: "queue" },
        })
      ).status(),
    ).toBe(403);
    expect((await accountOp(a, {}, "DELETE")).status()).toBe(200);
    expect(await db.user.count({ where: { id: ada } })).toBe(0);
    expect(await db.media.count({ where: { ownerId: ada } })).toBe(0);
    expect(await db.churchAffiliation.count({ where: { userId: ada } })).toBe(
      0,
    );
    expect((await admin.getUserById(ids[0])).data.user).toBeNull();
    await db.$disconnect();
    expect(leaks).toEqual([]);
  } finally {
    for (const p of pages) await p.close();
    const db = new PrismaClient({
      datasourceUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    });
    await db.user.updateMany({
      where: { authId: { in: ids.slice(1) } },
      data: { status: "test-retired" },
    });
    await db.$disconnect();
    for (const id of ids) await admin.deleteUser(id);
  }
});
