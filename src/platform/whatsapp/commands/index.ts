import { registerKnownCommand } from "../../../lib/command.js";
import type { WaCommand } from "../types.js";
import { banCommands } from "./ban.js";
import { groupinfoCommand, neopingCommand, pingCommand } from "./admin.js";
import { bratCommand } from "./brat.js";
import { burikCommand } from "./burik.js";
import { commandHelpCommand } from "./help.js";
import { createInfoCommand } from "./info.js";
import { daftarCommand } from "./daftar.js";
import { downloadCommands } from "./download.js";
import { menuCommand, picHeaderCommand } from "./menu.js";
import { ownerCommand } from "./owner.js";
import { nsfwCommand } from "./nsfw.js";
import { aiAskCommand } from "./ai-ask.js";
import { gelbooruCommand, danbooruCommand } from "./booru.js";
import { pinCommand } from "./pinterest.js";
import { pixivCommand } from "./pixiv.js";
import { rankCommands } from "./rank.js";
import { playCommand } from "./play.js";
import { quotaCommand } from "./quota.js";
import { smemeCommand } from "./smeme.js";
import { soundStickerCommand, stickerCommand } from "./sticker.js";
import { swgCommand } from "./swg.js";
import { statusCommand } from "./status.js";
import { sysCommand } from "./sys.js";
import { tsTestCommand } from "./ts-test.js";
import { toimgCommand } from "./toimg.js";
import { tovidCommand } from "./tovid.js";
import { qrCommand } from "./qr.js";
import { userinfoCommand } from "./userinfo.js";
import { casinoCommands } from "./casino.js";
import { chanceCommand } from "./chance.js";
import { purgeCommand } from "./purge.js";
import { economyCommands } from "./economy.js";
import { survivalCommands } from "./survival.js";
import { jobCommand } from "./job.js";
import { broadcastCommand } from "./broadcast.js";
import { wordleCommand, wordleSurrenderCommand } from "./wordle.js";
import { ulartanggaCommand } from "./ulartangga.js";
import { rpgCommand } from "./rpg.js";
import { stickerAddCommand, stickerRemoveCommand } from "./sticker-catalog.js";
import { aiResetCommand } from "./ai-reset.js";
import { addPersonalityCommand, switchPersonalityCommand } from "./personality.js";
import { rollCommand } from "./roll.js";
import { calcCommand, chooseCommand, flipCommand } from "./quick-tools.js";
import { base64Command, hashCommand, timeCommand, uuidCommand } from "./text-tools.js";
import { investCommand, statusInvestCommand } from "./invest.js";
import { shopCommand, skinCommand } from "./skin.js";
import { forgetUserCommand, resetAllCommand, resetMoneyCommand } from "./redzone.js";

// Every WhatsApp command, in menu order.
// so the shared enable/disable state applies to both platforms.
const ALL: WaCommand[] = [
  menuCommand,
  createInfoCommand(() => ALL.length),
  ownerCommand,
  daftarCommand,
  aiAskCommand,
  picHeaderCommand,
  commandHelpCommand,
  nsfwCommand,
  pingCommand,
  neopingCommand,
  groupinfoCommand,
  userinfoCommand,
  quotaCommand,
  shopCommand,
  skinCommand,
  ...casinoCommands,
  chanceCommand,
  ...economyCommands,
  ...survivalCommands,
  jobCommand,
  broadcastCommand,
  ...rankCommands,
  stickerCommand,
  soundStickerCommand,
  stickerAddCommand,
  stickerRemoveCommand,
  aiResetCommand,
  addPersonalityCommand,
  switchPersonalityCommand,
  smemeCommand,
  toimgCommand,
  tovidCommand,
  burikCommand,
  swgCommand,
  qrCommand,
  playCommand,
  bratCommand,
  ...downloadCommands,
  pinCommand,
  gelbooruCommand,
  danbooruCommand,
  pixivCommand,
  wordleCommand,
  wordleSurrenderCommand,
  ulartanggaCommand,
  rpgCommand,
  rollCommand,
  flipCommand,
  chooseCommand,
  calcCommand,
  timeCommand,
  uuidCommand,
  hashCommand,
  base64Command,
  ...banCommands,
  sysCommand,
  statusCommand,
  tsTestCommand,
  purgeCommand,
  investCommand,
  resetAllCommand,
  resetMoneyCommand,
  forgetUserCommand,
];

const byName = new Map<string, WaCommand>();
for (const command of ALL) {
  byName.set(command.name.toLowerCase(), command);
  // Commands only present on WhatsApp (e.g. "quota") must still be toggleable
  // with "!<command> on|off", which reads the shared known-command set.
  registerKnownCommand(command.name);
  for (const alias of command.aliases ?? []) {
    byName.set(alias.toLowerCase(), command);
    registerKnownCommand(alias);
  }
}
registerKnownCommand("d");
registerKnownCommand("ai");
registerKnownCommand("status_invest");
byName.set("status_invest", statusInvestCommand);

export function findCommand(name: string): WaCommand | undefined {
  return byName.get(name.toLowerCase());
}

export function allCommands(): WaCommand[] {
  return ALL;
}
