import test from "node:test";
import assert from "node:assert/strict";
import { recordPanelCommand, redactPanelText, registerPanelBridge } from "../src/lib/panel-bridge.js";

test("panel bridge redacts credentials, preserves command arguments, validates broadcast targets", async () => {
  assert.equal(redactPanelText(".play lagu favorit"), ".play lagu favorit");
  assert.equal(redactPanelText("$secret 123456"), "$secret [argumen disamarkan]");
  assert.ok(!redactPanelText('password="hello world"').includes("hello"));
  const connected = Object.getOwnPropertyDescriptor(process, "connected");
  const send = process.send;
  const messages: Array<Record<string, unknown>> = [];
  Object.defineProperty(process, "connected", { configurable: true, writable: true, value: true });
  process.send = ((message: Record<string, unknown>) => { messages.push(message); return true; }) as typeof process.send;
  let sent = 0;
  const stop = registerPanelBridge({ targets: () => [{ platform: "telegram", id: "-123", ready: true }], send: async () => { sent++; } });
  try {
    recordPanelCommand({platform:"whatsapp",messageId:"1",chatId:"1@g.us",userId:"lid:2",name:null,phone:null,groupId:"1@g.us",groupName:null,command:".play",text:".play hello\nworld"});
    assert.equal(messages[0]?.type, "panel-command");
    process.emit("message", {type:"panel-request",id:"ok",method:"broadcast.send",params:{platform:"telegram",id:"-123",text:"test",media:null}}, undefined);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent, 1);
    process.emit("message", {type:"panel-request",id:"bad",method:"broadcast.send",params:{platform:"telegram",id:"-999",text:"test",media:null}}, undefined);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent, 1);
    assert.ok(messages.some(message => message.id === "bad" && message.definitive === true));
  } finally {
    stop(); process.send = send;
    if (connected) Object.defineProperty(process, "connected", connected); else delete (process as {connected?:boolean}).connected;
  }
});
