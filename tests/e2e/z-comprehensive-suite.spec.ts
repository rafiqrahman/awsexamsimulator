import { expect, test } from "@playwright/test";

test.describe("Comprehensive Full-Feature E2E Suite (5 Mock Exams + 5 Study Sets + Parallel AI Gen + All Routes)", () => {
  test("verifies 5 mock exam sets, 5 study paper sets, parallel medium-thinking auto-approve generation, and every app feature without errors", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // =========================================================================
    // 1. Seed 80 synthetic test fixtures so all 5 mock exam presets can launch
    // =========================================================================
    await page.goto("/exam/setup");
    const seedBtn = page.getByTestId("seed-fixtures-btn");
    if (await seedBtn.isVisible()) {
      await seedBtn.click();
      await expect(page.getByTestId("setup-fixture-count")).toHaveText("80");
    }

    // =========================================================================
    // 2. Run 5 distinct Mock Exam Sets (2x Full 65q, 1x Practice 30q, 2x Practice 15q)
    // =========================================================================
    const mockExamPlans: Array<{
      preset: "strict_full" | "practice_30" | "practice_15";
      expectedQuestions: number;
      verifyReload?: boolean;
    }> = [
      { preset: "strict_full", expectedQuestions: 65, verifyReload: true },
      { preset: "practice_30", expectedQuestions: 30 },
      { preset: "practice_15", expectedQuestions: 15 },
      { preset: "strict_full", expectedQuestions: 65 },
      { preset: "practice_15", expectedQuestions: 15 },
    ];

    const completedExamIds: string[] = [];

    for (let i = 0; i < mockExamPlans.length; i += 1) {
      const plan = mockExamPlans[i]!;
      await page.goto("/exam/setup");
      await page.getByTestId(`preset-${plan.preset}`).click();
      await page.getByTestId("start-fixture-exam-btn").click();
      await expect(page).toHaveURL(/\/exam\/[^/]+\/instructions$/);

      const sessionId = page.url().split("/exam/")[1]!.split("/")[0]!;
      completedExamIds.push(sessionId);

      await page.getByTestId("start-exam-button").click();
      await expect(page).toHaveURL(new RegExp(`/exam/${sessionId}$`));
      await expect(page.getByTestId("question-counter")).toHaveText(
        `Question 1 of ${plan.expectedQuestions}`
      );

      // Verify strict exam secrecy on active API
      const activeRes = await request.get(`/api/exams/${sessionId}`);
      expect(activeRes.status()).toBe(200);
      const activeText = await activeRes.text();
      expect(activeText).not.toContain("correctOptionIds");
      expect(activeText).not.toContain("isPilot");

      // Answer Q1, flag it, and answer Q2
      await page.getByTestId("option-label-0").click();
      await page.getByTestId("flag-button").click();
      await expect(page.getByTestId("sync-status")).toHaveText("Saved");

      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.getByTestId("question-counter")).toHaveText(
        `Question 2 of ${plan.expectedQuestions}`
      );
      await page.getByTestId("option-label-1").click();
      await expect(page.getByTestId("sync-status")).toHaveText("Saved");

      if (plan.verifyReload) {
        await page.reload();
        await expect(page.getByTestId("question-counter")).toHaveText(
          `Question 1 of ${plan.expectedQuestions}`
        );
        await expect(page.getByTestId("option-label-0").locator("input")).toBeChecked();
      }

      // Open Review screen and submit exam
      await page.getByRole("button", { name: "Review Screen" }).click();
      await expect(page).toHaveURL(new RegExp(`/exam/${sessionId}/review$`));
      await page.getByTestId("review-submit-button").click();
      await page.getByTestId("confirm-review-submit").click();

      await expect(page).toHaveURL(new RegExp(`/exam/${sessionId}/results$`));
      await expect(page.getByTestId("raw-all-score")).toBeVisible();
      await expect(page.getByTestId("scoring-disclaimer")).toContainText("NOT 72% raw");
    }

    // Verify all 5 unique mock exams were created and show up in /results history
    expect(new Set(completedExamIds).size).toBe(5);
    await page.goto("/results");
    for (const examId of completedExamIds) {
      await expect(page.locator(`a[href="/exam/${examId}/results"]`)).toBeVisible();
    }

    // =========================================================================
    // 3. Configure Providers & Run Parallel 5-Item Batch (Medium Thinking + Auto-Approve ON)
    // =========================================================================
    await page.goto("/settings/providers");
    const passphraseInput = page.getByTestId("vault-passphrase-input");
    if (await passphraseInput.isVisible()) {
      await passphraseInput.fill("E2EMasterPassphrase2026!");
      await page.getByTestId("vault-unlock-btn").click();
      await expect(page.getByTestId("vault-status-badge")).toHaveText("Unlocked");
    }

    await page.getByTestId("api-key-input-openai").fill("sk-e2e-suite-openai-9999");
    await page.getByTestId("save-key-btn-openai").click();
    await expect(page.getByTestId("provider-status-openai")).toContainText("••••9999");

    await page.getByTestId("api-key-input-gemini").fill("AIzaSyE2ESuiteGemini8888");
    await page.getByTestId("save-key-btn-gemini").click();
    await expect(page.getByTestId("provider-status-gemini")).toContainText("••••8888");

    await page.getByTestId("refresh-models-btn-openai").click();
    await expect(page.getByTestId("provider-feedback-openai")).toContainText("live models");

    await page.getByTestId("refresh-models-btn-gemini").click();
    await expect(page.getByTestId("provider-feedback-gemini")).toContainText("live models");

    await page
      .getByTestId("role-select-generator")
      .selectOption("gemini::mock-gemini-pro");
    await page
      .getByTestId("role-select-reviewer")
      .selectOption("openai::mock-openai-reasoning");

    // Verify defaults on /admin/generate: 5 parallel workers, medium thinking, auto-approve ON
    await page.goto("/admin/generate");
    await expect(page.getByTestId("gen-concurrency-select")).toHaveValue("5");
    await expect(page.getByTestId("gen-reasoning-select")).toHaveValue("medium");
    await expect(page.getByTestId("auto-approve-checked-toggle")).toBeChecked();

    // Generate 5 items in parallel -> auto-approved on 100% blind review agreement
    await page.getByTestId("gen-count-select").selectOption("5");
    await page.getByTestId("generate-batch-btn").click();
    await expect(page.getByTestId("gen-job-notice")).toContainText("5 valid drafts created", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("gen-job-notice")).toContainText("5 independently checked");

    // Inspect the completed job detail page
    await page.getByRole("link", { name: "Inspect" }).first().click();
    await expect(page).toHaveURL(/\/admin\/jobs\/[^/]+$/);
    await expect(page.getByText("Valid: 5/5")).toBeVisible();

    // Return and test Clear Queue while preserving the 5 approved questions
    await page.goto("/admin/generate");
    await page.getByTestId("clear-jobs-queue-btn").click();
    await expect(page.getByTestId("gen-job-notice")).toContainText("Cleared");

    await page.goto("/dashboard");
    const approvedText = await page.getByTestId("approved-bank-count").textContent();
    expect(Number.parseInt(approvedText?.trim() ?? "0", 10)).toBeGreaterThanOrEqual(5);

    // =========================================================================
    // 4. Complete 5 Distinct Study Paper Sets (All, D1, D2, D3, D4) + Guided + Targeted
    // =========================================================================
    const studySetDomains: Array<"ALL" | "D1" | "D2" | "D3" | "D4"> = [
      "ALL",
      "D1",
      "D2",
      "D3",
      "D4",
    ];

    await page.goto("/study");
    for (const dom of studySetDomains) {
      if (dom !== "ALL") {
        await Promise.all([
          page.waitForResponse(
            (res) => res.url().includes("/api/study/sessions") && res.status() === 200
          ),
          page.getByLabel("Study domain").selectOption(dom),
        ]);
      }
      await expect(page.getByTestId("study-question-card")).toBeVisible();
      await page.getByTestId("study-option-0").check();
      await expect(page.getByTestId("study-check-btn")).toBeEnabled();
      await page.getByTestId("study-check-btn").click();
      await expect(page.getByTestId("study-feedback-panel")).toBeVisible();
      await expect(page.getByTestId("study-explanation-0")).toBeVisible();
    }

    // Guided Reasoning 3-stage study set
    await page.goto("/study/guided");
    await expect(page.getByTestId("guided-card")).toBeVisible();
    await page.getByTestId("guided-reasoning-input").fill("Evaluate Multi-AZ resilience vs cost.");
    await page.getByTestId("guided-reveal-options-btn").click();
    await page.getByTestId("guided-hint-btn").click();
    await expect(page.getByTestId("guided-hint-box")).toBeVisible();
    await page.getByTestId("guided-option-0").click();
    await page.getByTestId("guided-submit-btn").click();
    await expect(page.getByTestId("guided-result-panel")).toBeVisible();

    // Targeted Practice & Error Review study set
    await page.goto("/practice/targeted");
    await expect(page.getByRole("heading", { name: /Targeted Practice/i })).toBeVisible();

    // =========================================================================
    // 5. Verify Analytics, Governance, Sources, Settings, Help & Backup Roundtrip
    // =========================================================================
    await page.goto("/analytics");
    await expect(
      page.getByRole("heading", { name: /Learning Analytics/i, level: 1 })
    ).toBeVisible();

    await page.goto("/admin/questions");
    await expect(page.getByRole("heading", { name: /Question Bank/i })).toBeVisible();
    const exportRes = await request.get("/api/admin/questions/export?status=APPROVED");
    expect(exportRes.status()).toBe(200);
    const exported = await exportRes.json();
    expect(exported.questions.length).toBeGreaterThanOrEqual(5);

    await page.goto("/admin/validation");
    await expect(
      page.getByRole("heading", { name: /Validation & Approval Queue/i, level: 1 })
    ).toBeVisible();

    await page.goto("/admin/sources");
    await expect(page.getByRole("heading", { name: /AWS Source/i })).toBeVisible();

    await page.goto("/settings/data");
    await expect(page.getByTestId("download-backup-btn")).toBeVisible();
    const backupRes = await request.get("/api/admin/backups");
    expect(backupRes.status()).toBe(200);
    const backupText = await backupRes.text();
    expect(backupText).toContain('"includesSecrets":false');
    expect(backupText).not.toContain("sk-e2e-suite-openai-9999");
    expect(backupText).not.toContain("AIzaSyE2ESuiteGemini8888");

    // Smoke-check remaining utility pages
    for (const route of ["/settings/preferences", "/settings/models", "/help"]) {
      const res = await page.goto(route);
      expect(res?.status()).toBe(200);
    }

    // Zero uncaught client runtime errors across the entire app
    expect(pageErrors).toEqual([]);
  });
});
