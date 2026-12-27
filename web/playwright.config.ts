import { defineConfig } from "@playwright/test";

const python = process.env.PYTHON ?? ".venv/bin/python";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: { actionTimeout: 10_000, baseURL: "http://localhost:8100", viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  webServer: {
    command: `${python} -m tests.serve ../web/test-results/samples`,
    cwd: "../api",
    url: "http://localhost:8100/api/health",
    timeout: 90_000,
    stderr: "ignore",
  },
});
