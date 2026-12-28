import { expect, test, type Locator, type Page } from "@playwright/test";
import { importJWK, SignJWT } from "jose";

const PROJECT_ID = "studytrack-placeholder";

async function createE2EGuestToken(userId: string): Promise<string> {
  const privateJwkRaw = process.env.STUDYTRACK_E2E_PRIVATE_JWK;
  const kid = process.env.STUDYTRACK_E2E_KID ?? "studytrack-e2e-rs256-1";
  if (!privateJwkRaw) {
    throw new Error("STUDYTRACK_E2E_PRIVATE_JWK is not set by playwright.config.ts");
  }
  const privateKey = await importJWK(JSON.parse(privateJwkRaw), "RS256");
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    sub: userId,
    auth_time: now,
    firebase: { sign_in_provider: "anonymous" },
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT", kid })
    .setIssuer(`https://securetoken.google.com/${PROJECT_ID}`)
    .setAudience(PROJECT_ID)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(privateKey);
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function assertNonOverlapping(locators: Locator[]) {
  const boxes = await Promise.all(locators.map((loc) => loc.boundingBox()));
  for (const box of boxes) {
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const overlaps =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      expect(overlaps).toBe(false);
    }
  }
}

function attachRuntimeErrorListeners(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  return {
    assertClean: () => {
      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    },
  };
}

for (const viewport of [
  { name: "desktop", width: 1280, height: 800, isMobile: false },
  { name: "mobile", width: 375, height: 812, isMobile: true },
] as const) {
  test.describe(`StudyTrack Responsive UI (${viewport.name} ${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("renders AuthView cleanly in dark & light themes without overflow or overlapping CTAs", async ({
      page,
    }) => {
      const errors = attachRuntimeErrorListeners(page);
      await page.emulateMedia({ colorScheme: "dark" });
      await page.goto("/");

      await expect(
        page.getByRole("heading", { name: /Keep study sessions and revisions on schedule/i }),
      ).toBeVisible();

      const guestBtn = page.getByRole("button", { name: /Try as Guest/i });
      const emailBtn = page.locator('button[type="submit"]');
      const googleBtn = page.getByRole("button", { name: /Continue with Google/i });
      await expect(guestBtn).toBeVisible();
      await expect(emailBtn).toBeVisible();
      await expect(googleBtn).toBeVisible();

      await assertNonOverlapping([guestBtn, emailBtn, googleBtn]);
      await assertNoHorizontalOverflow(page);

      // Toggle dark -> light theme on AuthView
      const themeToggle = page.getByRole("button", { name: /Switch to light theme/i });
      await themeToggle.click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await assertNoHorizontalOverflow(page);

      errors.assertClean();
    });

    test("navigates all authenticated views, logs sessions, renders Chart.js, toggles themes, and respects reduced motion", async ({
      page,
    }) => {
      const errors = attachRuntimeErrorListeners(page);
      const guestUserId = `e2e-guest-${viewport.name}-${Date.now()}`;
      const idToken = await createE2EGuestToken(guestUserId);

      await page.emulateMedia({ colorScheme: "dark" });
      await page.addInitScript(
        (session) => {
          window.sessionStorage.setItem("studytrack_test_auth", JSON.stringify(session));
        },
        { idToken, userId: guestUserId, isGuest: true },
      );

      await page.goto("/");

      // DueView loads seeded guest data
      await expect(page.getByRole("heading", { name: "Due queue" })).toBeVisible();
      await expect(page.locator(".due-card").first()).toBeVisible();
      await expect(page.locator(".pill-interval").first()).toBeVisible();
      await expect(page.getByText("Guest 24h sandbox")).toBeVisible();
      await assertNoHorizontalOverflow(page);

      const sidebar = page.locator("aside.sidebar");
      const mobileTabs = page.locator("nav.mobile-tabs");
      if (viewport.isMobile) {
        await expect(sidebar).toBeHidden();
        await expect(mobileTabs).toBeVisible();
        const tabButtons = mobileTabs.locator("button.mobile-tab");
        expect(await tabButtons.count()).toBe(5);
        for (let i = 0; i < 5; i++) {
          const box = await tabButtons.nth(i).boundingBox();
          expect(box).not.toBeNull();
          expect(box!.height).toBeGreaterThanOrEqual(44);
        }
      } else {
        await expect(sidebar).toBeVisible();
        await expect(mobileTabs).toBeHidden();
      }

      // Open "Mark revised" native <dialog>, submit a revision log, and verify it closes
      await page.locator(".due-card").first().getByRole("button", { name: "Mark revised" }).click();
      const dialog = page.locator("dialog.glass-modal");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Save session" }).click();
      await expect(dialog).toBeHidden();
      await assertNoHorizontalOverflow(page);

      // Helper to switch tabs via sidebar (desktop) or bottom tab bar (mobile)
      const navContainer = viewport.isMobile ? mobileTabs : sidebar;

      // TopicsView: create a new topic
      await navContainer.getByRole("button", { name: "Topics" }).click();
      await expect(page.getByRole("heading", { name: "Subjects and topics" })).toBeVisible();
      await assertNoHorizontalOverflow(page);

      await page.getByRole("button", { name: "+ New topic" }).click();
      await page.getByLabel("Subject", { exact: true }).fill("Distributed Systems");
      await page.getByLabel("Topic name", { exact: true }).fill("Raft Consensus");
      await page.getByRole("button", { name: "Create topic" }).click();
      await expect(page.getByRole("heading", { name: "Raft Consensus" })).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // HistoryView: today IST shows the revision just logged
      await navContainer.getByRole("button", { name: "History" }).click();
      await expect(page.getByRole("heading", { name: "Study history" })).toBeVisible();
      await expect(page.locator(".log-row").first()).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // ReportsView: Chart.js canvases render with non-zero bounding boxes
      await navContainer.getByRole("button", { name: "Reports" }).click();
      await expect(page.getByRole("heading", { name: "Progress reports" })).toBeVisible();
      const canvases = page.locator("canvas");
      await expect(canvases).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        const box = await canvases.nth(i).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.height).toBeGreaterThan(0);
      }
      await assertNoHorizontalOverflow(page);

      // DataView: export & import controls + light theme toggle
      await navContainer.getByRole("button", { name: "Data" }).click();
      await expect(page.getByRole("heading", { name: "Backup and account" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Download CSV" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Download JSON" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Merge & import" })).toBeVisible();
      await expect(page.getByLabel("Backup JSON")).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // Toggle light theme inside authenticated shell
      await page.getByRole("button", { name: /Switch to light theme/i }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await assertNoHorizontalOverflow(page);

      // Verify prefers-reduced-motion disables .view-reveal animation
      await page.emulateMedia({ reducedMotion: "reduce" });
      await navContainer.getByRole("button", { name: "Due" }).click();
      await expect(page.getByRole("heading", { name: "Due queue" })).toBeVisible();
      const animationName = await page
        .locator("section.view-reveal")
        .first()
        .evaluate((el) => getComputedStyle(el).animationName);
      expect(animationName).toBe("none");

      errors.assertClean();
    });
  });
}
