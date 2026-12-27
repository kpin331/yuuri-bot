import { getCommandPrefix } from "../../../lib/config.js";
import {
  applyJob,
  getActiveJob,
  jobApplyMessage,
  jobListMessage,
  jobStatusMessage,
} from "../../../lib/jobs.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

export const jobCommand: WaCommand = {
  name: "job",
  free: true,
  run: async ({ message, args }) => {
    const prefix = getCommandPrefix();
    const reply = replyTo(message);
    const parts = args.trim().split(/\s+/).filter(Boolean);
    const action = (parts[0] ?? "list").toLowerCase();

    if (action === "list") {
      await sendText(reply, jobListMessage(prefix));
      return;
    }
    if (action === "apply") {
      const profession = parts.slice(1).join(" ");
      if (!profession) {
        await sendText(reply, `Cara pakai: ${prefix}job apply <profesi>. Lihat daftar dengan ${prefix}job list.`);
        return;
      }
      const result = applyJob(message.userId, message.chatId, profession);
      await sendText(reply, jobApplyMessage(result, prefix));
      return;
    }
    if (action === "status") {
      await sendText(reply, jobStatusMessage(getActiveJob(message.userId), prefix));
      return;
    }
    await sendText(reply, `Cara pakai: ${prefix}job list|apply|status.`);
  },
};
