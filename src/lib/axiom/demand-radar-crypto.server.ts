import "server-only";

import { randomBytes } from "node:crypto";

export { sourceVideoHash } from "./parts-digest.ts";

export function mintApprovalToken(): string {
  return randomBytes(24).toString("base64url");
}