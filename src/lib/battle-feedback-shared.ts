// Constants shared between the feedback library and the client. Kept apart
// from battle-feedback.ts because that module reaches for Prisma and
// node:crypto, neither of which belongs in a browser bundle.
export const MAX_COMMENT_LENGTH = 500;
