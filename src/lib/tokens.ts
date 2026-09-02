import { randomBytes } from "crypto";

// A per-side battle credential. Unguessable is all it needs to be. Kept out
// of utils.ts so that file stays importable from client components.
export function generateToken(): string {
  return randomBytes(18).toString("base64url");
}
