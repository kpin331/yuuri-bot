import { logCommandError } from "../../../lib/command-error.js";
import { formatTestReport, runTestSuite, type TestRunResult } from "../../../lib/test-runner.js";
import { splitStatusMessage } from "../../../lib/system-status.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

type TestRun = () => Promise<TestRunResult>;

export function createTsTestCommand(run: TestRun = runTestSuite): WaCommand {
  return {
    name: "ts-test",
    ownerOnly: true,
    free: true,
    run: async ({ message }) => {
      const reply = replyTo(message);
      await sendText(reply, "menjalankan tests...");
      try {
        const result = await run();
        for (const chunk of splitStatusMessage(formatTestReport(result))) {
          await sendText(reply, chunk);
        }
      } catch (error) {
        logCommandError("whatsapp .ts-test", error);
        const reason = error instanceof Error ? error.message : String(error);
        await sendText(reply, `Tes gagal dijalankan: ${reason}`);
      }
    },
  };
}

export const tsTestCommand = createTsTestCommand();
