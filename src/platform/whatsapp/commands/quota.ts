import { quotaPurchaseMessage } from "../../../lib/quota-economy.js";
import { getCommandPrefix } from "../../../lib/config.js";
import { maybeSendEasterEgg } from "../easter-egg.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

export const quotaCommand: WaCommand = {
  name: "quota",
  free: true,
  run: async ({ message, args, role }) => {
    const reply = replyTo(message);
    let successCost: number | null = null;
    const response = quotaPurchaseMessage("whatsapp", message.userId, role, message.name, args, getCommandPrefix(), (cost) => { successCost = cost; });
    await sendText(reply, response);
    await maybeSendEasterEgg(reply, successCost);
  },
};
