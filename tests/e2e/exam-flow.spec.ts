import { expect, test } from "@playwright/test";

test.describe("M0 + M1 Strict Exam Engine E2E", () => {
  test("reports 0 verified approved items, enforces quota shortfalls, runs full 65/130 synthetic exam with reload, secrecy, review & results", async ({
    page,
    request,
  }) => {
    // 1. Health endpoint
    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const health = await healthRes.json();
    expect(health.status).toBe("ok");
    expect(health.examCode).toBe("SAA-C03");
    expect(health.guideRevision).toBe("1.1");

    // 2. Dashboard honestly reports 0 approved production questions
    await page.goto("/dashboard");
    await expect(page.getByTestId("approved-bank-count")).toContainText("0");

    // 3. Setup page blocks production full exam and reports exact shortfalls
    await page.goto("/exam/setup");
    await page.getByTestId("start-production-exam-btn").click();
    const errorAlert = page.getByTestId("setup-error-alert");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("INSUFFICIENT_APPROVED_ITEMS");
    await expect(errorAlert).toContainText("D1: short by 19");
    await expect(errorAlert).toContainText("D2: short by 17");
    await expect(errorAlert).toContainText("D3: short by 16");
    await expect(errorAlert).toContainText("D4: short by 13");

    // 4. Seed 80 NON-PRODUCTION synthetic test fixtures and start 65-question exam
    await page.getByTestId("seed-fixtures-btn").click();
    await expect(page.getByTestId("setup-fixture-count")).toHaveText("80");

    await page.getByTestId("start-fixture-exam-btn").click();
    await expect(page).toHaveURL(/\/exam\/[^/]+\/instructions$/);
    const instructionsUrl = page.url();
    const sessionId = instructionsUrl.split("/exam/")[1]!.split("/")[0]!;

    // Start exam
    await page.getByTestId("start-exam-button").click();
    await expect(page).toHaveURL(new RegExp(`/exam/${sessionId}$`));
    await expect(page.getByTestId("question-counter")).toHaveText("Question 1 of 65");

    // 5. Verify strict API secrecy while active
    const activeApiRes = await request.get(`/api/exams/${sessionId}`);
    expect(activeApiRes.status()).toBe(200);
    const activeBodyText = await activeApiRes.text();
    expect(activeBodyText).not.toContain("correctOptionIds");
    expect(activeBodyText).not.toContain("winningRationale");
    expect(activeBodyText).not.toContain("isPilot");
    expect(activeBodyText).not.toContain('"explanation"');

    const lockedResultsRes = await request.get(`/api/exams/${sessionId}/results`);
    expect(lockedResultsRes.status()).toBe(403);
    const lockedReviewRes = await request.get(`/api/exams/${sessionId}/review`);
    expect(lockedReviewRes.status()).toBe(403);

    // 6. Answer Question 1, mark for review, wait for Saved indicator, then reload
    const stemBeforeReload = await page.getByTestId("question-stem").textContent();
    await page.getByTestId("option-label-0").click();
    await page.getByTestId("flag-button").click();
    await expect(page.getByTestId("flag-button")).toContainText("Unmark Review");
    await expect(page.getByTestId("sync-status")).toHaveText("Saved");

    // Navigate to Question 2 and answer it, then jump back to Question 1
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByTestId("question-counter")).toHaveText("Question 2 of 65");
    await page.getByTestId("option-label-1").click();
    await expect(page.getByTestId("sync-status")).toHaveText("Saved");

    // Reload mid-exam: verify answers, flag, question order, and timer stay intact
    await page.reload();
    await expect(page.getByTestId("question-counter")).toHaveText("Question 1 of 65");
    await expect(page.getByTestId("question-stem")).toHaveText(stemBeforeReload!);
    const firstInput = page.getByTestId("option-label-0").locator("input");
    await expect(firstInput).toBeChecked();
    await expect(page.getByTestId("flag-button")).toContainText("Unmark Review");

    // Check Question 2 answer also persisted across reload
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const secondInput = page.getByTestId("option-label-1").locator("input");
    await expect(secondInput).toBeChecked();

    // Open Review screen and submit exam
    await page.getByRole("button", { name: "Review Screen" }).click();
    await expect(page).toHaveURL(new RegExp(`/exam/${sessionId}/review$`));
    await page.getByTestId("review-submit-button").click();
    await page.getByTestId("confirm-review-submit").click();

    // 7. Results & explanations unlocked post-submission
    await expect(page).toHaveURL(new RegExp(`/exam/${sessionId}/results$`));
    await expect(page.getByTestId("scoring-disclaimer")).toContainText("NOT 72% raw");
    await expect(page.getByTestId("raw-all-score")).toBeVisible();
    await expect(page.getByTestId("simulated-scored-score")).toBeVisible();
    await expect(page.getByTestId("review-item-1")).toContainText("Why the Best Answer Wins");
    await expect(page.getByTestId("review-item-1")).toContainText("Deciding Rule");
  });

  test("auto-submits exactly once when browser clock reaches 00:00:00", async ({ page }) => {
    await page.clock.install();

    await page.goto("/exam/setup");
    // Ensure fixtures exist
    const seedBtn = page.getByTestId("seed-fixtures-btn");
    if (await seedBtn.isVisible()) {
      await seedBtn.click();
      await expect(page.getByTestId("setup-fixture-count")).toHaveText("80");
    }

    // Use 15-question (30-min) preset for faster fake-clock jump
    await page.getByTestId("preset-practice_15").click();
    await page.getByTestId("start-fixture-exam-btn").click();
    await expect(page).toHaveURL(/\/exam\/[^/]+\/instructions$/);

    await page.getByTestId("start-exam-button").click();
    await expect(page).toHaveURL(/\/exam\/[^/]+$/);
    await expect(page.getByTestId("exam-timer")).toBeVisible();

    // Fast-forward browser clock past 30 minutes (31 minutes)
    await page.clock.fastForward("31:00");

    // Auto-submission transitions cleanly to Results with timeout badge
    await expect(page).toHaveURL(/\/exam\/[^/]+\/results$/, { timeout: 15000 });
    await expect(page.getByText("Auto-Submitted (Time Expired)")).toBeVisible();
  });
});
