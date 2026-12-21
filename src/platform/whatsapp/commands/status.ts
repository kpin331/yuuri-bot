import { formatServiceStatus, getServiceStatus, type ServiceStatusReport } from "../../../lib/service-status.js";
import { splitStatusMessage } from "../../../lib/system-status.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

export function createStatusCommand(
  loadStatus: () => Promise<ServiceStatusReport> = getServiceStatus,
): WaCommand {
  return {
    name: "status",
    ownerOnly: true,
    free: true,
    awardXp: false,
    run: async ({ message }) => {
      const report = formatServiceStatus(await loadStatus());
      const reply = replyTo(message);
      for (const chunk of splitStatusMessage(report)) {
        await sendText(reply, chunk);
      }
    },
  };
}

export const statusCommand = createStatusCommand();
