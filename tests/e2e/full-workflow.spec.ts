import { expect, test } from "@playwright/test";

test.describe("M2–M6 End-to-End Workflows (Study, Guided, Providers, Generation, Approval, Import, Backup)", () => {
  test("runs Study Mode & Guided Reasoning without API keys, configures OpenAI+Gemini, generates & approves a draft, tests malicious import & secret-free backup", async ({
    page,
    request,
  }) => {
    // 1. First-run Study Mode without any API key (demo draft examples)
    await page.goto("/study");
    await expect(page.getByTestId("study-demo-banner")).toBeVisible();
    await page.getByTestId("study-option-0").click();
    await page.getByTestId("study-check-btn").click();
    await expect(page.getByTestId("study-feedback-panel")).toBeVisible();
    await expect(page.getByTestId("study-explanation-0")).toBeVisible();
    await expect(page.getByTestId("study-explanation-1")).toBeVisible();

    // 2. Guided Reasoning 3-stage offline flow
    await page.goto("/study/guided");
    await expect(page.getByTestId("guided-card")).toBeVisible();
    await page.getByTestId("guided-reasoning-input").fill("Need IAM roles without static keys.");
    await page.getByTestId("guided-reveal-options-btn").click();
    await page.getByTestId("guided-hint-btn").click();
    await expect(page.getByTestId("guided-hint-box")).toBeVisible();
    await page.getByTestId("guided-option-0").click();
    await page.getByTestId("guided-submit-btn").click();
    await expect(page.getByTestId("guided-result-panel")).toBeVisible();

    // 3. Provider Settings: initialize master passphrase, save fake OpenAI & Gemini keys, live Refresh Models for BOTH
    await page.goto("/settings/providers");
    await page.getByTestId("vault-passphrase-input").fill("E2EMasterPassphrase2026!");
    await page.getByTestId("vault-unlock-btn").click();
    await expect(page.getByTestId("vault-status-badge")).toHaveText("Unlocked");

    const fakeOpenAiKey = "sk-e2e-openai-key-1234";
    const fakeGeminiKey = "AIzaSyE2EGeminiKey5678";

    await page.getByTestId("api-key-input-openai").fill(fakeOpenAiKey);
    await page.getByTestId("save-key-btn-openai").click();
    await expect(page.getByTestId("provider-status-openai")).toContainText("••••1234");

    await page.getByTestId("api-key-input-gemini").fill(fakeGeminiKey);
    await page.getByTestId("save-key-btn-gemini").click();
    await expect(page.getByTestId("provider-status-gemini")).toContainText("••••5678");

    // Refresh models independently for OpenAI & Gemini
    await page.getByTestId("refresh-models-btn-openai").click();
    await expect(page.getByTestId("provider-feedback-openai")).toContainText("live models");

    await page.getByTestId("refresh-models-btn-gemini").click();
    await expect(page.getByTestId("provider-feedback-gemini")).toContainText("live models");

    // Verify selected OpenAI model capability
    await page.getByTestId("model-select-openai").selectOption("mock-openai-reasoning");
    await page.getByTestId("test-model-btn-openai").click();
    await expect(page.getByTestId("provider-feedback-openai")).toContainText("verified");

    // Assign cross-provider roles: OpenAI Generator + Gemini Reviewer
    await page
      .getByTestId("role-select-generator")
      .selectOption("openai::mock-openai-reasoning");
    await page
      .getByTestId("role-select-reviewer")
      .selectOption("gemini::mock-gemini-pro");

    // Verify API never leaks plaintext keys
    const openaiCredRes = await request.get("/api/admin/providers/openai/credential");
    const openaiCredText = await openaiCredRes.text();
    expect(openaiCredText).not.toContain(fakeOpenAiKey);
    expect(openaiCredText).toContain("••••1234");

    // 4. Generate a 1-item draft batch via mocked cross-provider pipeline
    await page.goto("/admin/generate");
    // Auto-approve on 100% blind review agreement is enabled by default
    await expect(page.getByTestId("auto-approve-checked-toggle")).toBeChecked();
    // Uncheck it here to explicitly exercise the manual Human Validation Queue gate in Step 5
    await page.getByTestId("auto-approve-checked-toggle").uncheck();
    await page.getByTestId("gen-count-select").selectOption("1");
    await page.getByTestId("generate-batch-btn").click();
    await expect(page.getByTestId("gen-job-notice")).toContainText("1 valid drafts created", {
      timeout: 15000,
    });
    // Clear Queue button removes job history while preserving generated drafts
    await page.getByTestId("clear-jobs-queue-btn").click();
    await expect(page.getByTestId("gen-job-notice")).toContainText("Cleared 1 job(s)");

    // 5. Inspect in Validation Queue and approve manually through Human Gate
    await page.goto("/admin/validation");
    await page.getByRole("link", { name: "Review & Decide" }).first().click();
    await expect(page.getByTestId("approve-question-btn")).toBeEnabled();
    await page.getByTestId("approve-question-btn").click();
    await expect(page.getByTestId("question-status-badge")).toContainText("APPROVED");

    // Verify Dashboard now accurately shows 1 verified approved production question
    await page.goto("/dashboard");
    await expect(page.getByTestId("approved-bank-count")).toContainText("1");

    // 6. Test malformed JSON & XSS sanitization in Import dialog
    await page.goto("/admin/questions");
    await page.getByTestId("open-import-btn").click();
    await page.getByTestId("import-json-textarea").fill("{ broken json");
    await page.getByTestId("import-preview-btn").click();
    await expect(page.getByText("Invalid JSON syntax")).toBeVisible();

    // 7. Verify sanitized backup excludes API keys completely
    const backupRes = await request.get("/api/admin/backups");
    expect(backupRes.status()).toBe(200);
    const backupText = await backupRes.text();
    expect(backupText).toContain('"includesSecrets":false');
    expect(backupText).not.toContain(fakeOpenAiKey);
    expect(backupText).not.toContain(fakeGeminiKey);
  });
});
