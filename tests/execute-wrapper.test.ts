import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { executeWrapper } from "@/executors/shared";
import { normalizeExperimentResult } from "@/experiment-result";
import { buildOutputEnvelope } from "@/output";

describe("executeWrapper process outcome", () => {
  it.each([
    {
      name: "reports success only on a zero process exit",
      exitCode: 0,
      status: { status: "ok" },
      expectedError: null,
      expectedStatus: "passed",
    },
    {
      name: "reports a process error even when the wrapper already wrote success",
      exitCode: 1,
      status: { status: "ok" },
      expectedStatus: "error",
      expectedError: {
        name: "RunnerError",
        isRegression: false,
        message: expect.stringContaining("exited after writing success status"),
      },
    },
    {
      name: "preserves the wrapper's structured regression on a nonzero process exit",
      exitCode: 1,
      status: {
        status: "error",
        error_name: "RegressionError",
        message: "Accuracy dropped",
        is_regression: true,
      },
      expectedStatus: "regression",
      expectedError: {
        name: "RegressionError",
        message: "Accuracy dropped",
        isRegression: true,
      },
    },
  ])("$name", async ({ exitCode, status, expectedError, expectedStatus }) => {
    const fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), "langfuse-exit-test-"));
    try {
      const wrapperPath = path.join(fixtureDir, "wrapper.mjs");
      await fs.writeFile(
        wrapperPath,
        [
          'import { writeFileSync } from "node:fs";',
          'writeFileSync(process.argv[3], JSON.stringify({ runName: "Fixture" }));',
          `writeFileSync(process.argv[4], ${JSON.stringify(JSON.stringify(status))});`,
          `process.exitCode = ${exitCode};`,
        ].join("\n"),
        "utf8",
      );
      const result = await executeWrapper({
        scriptPath: "unused.mjs",
        scriptName: "unused.mjs",
        runtime: "node",
        command: process.execPath,
        wrapperPath,
        runnerEnv: {},
        runtimeLabel: "Node",
      });
      expect(result.result).toEqual({ runName: "Fixture" });
      if (expectedError === null) {
        expect(result.error).toBeNull();
      } else {
        expect(result.error).toMatchObject(expectedError);
      }

      const envelope = buildOutputEnvelope({
        results: [
          {
            ...result,
            normalizedResult: normalizeExperimentResult(result.result),
            langfuseExperimentUrl: null,
          },
        ],
        actionMetadata: {},
      });
      expect(envelope.results[0].status).toBe(expectedStatus);
    } finally {
      await fs.rm(fixtureDir, { recursive: true, force: true });
    }
  });
});
