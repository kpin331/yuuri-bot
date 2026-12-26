import type { Contact, GroupParticipant } from "@whiskeysockets/baileys";
import {
  getWaContactName,
  getWaDisplayName,
  recordWaAliases,
  recordWaContactName,
  resolveWaUserId,
} from "../../lib/db.js";
import { jidDigits } from "./identity.js";

export const UNKNOWN_MEMBER_NAME = "Member";

const PRIORITY_NOTIFY = 3;
const PRIORITY_NAME = 2;
const PRIORITY_USERNAME = 1;

function cleanName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed : null;
}

export function identityKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^lid:/i.test(trimmed)) {
    const digits = trimmed.slice(4).replace(/\D/g, "");
    return digits ? `lid:${digits}` : null;
  }
  const digits = jidDigits(trimmed);
  if (!digits) return null;
  if (trimmed.toLowerCase().includes("@lid")) return `lid:${digits}`;
  return digits;
}

export function identityKeys(...values: Array<string | null | undefined>): string[] {
  const keys = new Set<string>();
  for (const value of values) {
    const key = identityKey(value);
    if (key) keys.add(key);
  }
  return [...keys];
}

export function contactIdentityKeys(contact: Partial<Contact>): string[] {
  return identityKeys(contact.phoneNumber, contact.id, contact.lid);
}

export function rememberContactNames(contacts: Array<Partial<Contact>>): void {
  for (const contact of contacts) {
    const keys = contactIdentityKeys(contact);
    if (keys.length === 0) continue;
    const phoneKey = keys.find((key) => !key.startsWith("lid:"));
    if (phoneKey) {
      recordWaAliases(phoneKey, keys.filter((key) => key !== phoneKey));
    }
    const notify = cleanName(contact.notify);
    if (notify) {
      recordWaContactName(keys, notify, PRIORITY_NOTIFY);
      continue;
    }
    const saved = cleanName(contact.name);
    if (saved) {
      recordWaContactName(keys, saved, PRIORITY_NAME);
      continue;
    }
    const username = cleanName(contact.username);
    if (username) {
      recordWaContactName(keys, username, PRIORITY_USERNAME);
    }
  }
}

export function rememberIncomingName(
  identities: string[],
  name: string | null | undefined,
): void {
  const cleaned = cleanName(name);
  if (cleaned) recordWaContactName(identities, cleaned, PRIORITY_NOTIFY);
}

function storedNameFor(identities: string[]): string | null {
  const direct = getWaContactName(identities);
  if (direct) return direct;
  for (const identity of identities) {
    const resolved = resolveWaUserId(identity);
    if (resolved === identity) continue;
    const contactName = getWaContactName([resolved]);
    if (contactName) return contactName;
  }
  for (const identity of identities) {
    const resolved = resolveWaUserId(identity);
    const displayName = getWaDisplayName(resolved) ?? getWaDisplayName(identity);
    if (displayName) return displayName;
  }
  return null;
}

export function resolveParticipantName(participant: GroupParticipant): string {
  const eventName = cleanName(participant.notify) ?? cleanName(participant.name);
  if (eventName) return eventName;
  const stored = storedNameFor(contactIdentityKeys(participant));
  if (stored) return stored;
  return cleanName(participant.username) ?? UNKNOWN_MEMBER_NAME;
}
