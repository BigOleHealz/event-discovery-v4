import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { schema } from "@event-discovery/db";
import { getDb } from "./db";
import { forgetInvitedAddress } from "./invites";

export const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

/**
 * Google's tokens are only needed while signing in, and nothing here calls Google for the person
 * afterward, so they are never stored. Null, not left out, so signing in again clears older ones.
 */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};
const dropGoogleTokens = async (account: { providerId?: string }) =>
  account.providerId === "google" ? { data: NO_TOKENS } : undefined;

function createAuth() {
  return betterAuth({
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
      // Deleting an account removes rows from several tables: all of them, or none.
      transaction: true,
    }),
    databaseHooks: {
      account: { create: { before: dropGoogleTokens }, update: { before: dropGoogleTokens } },
    },
    user: {
      // The rest goes with the user row, through `on delete cascade` in the schema.
      deleteUser: { enabled: true, beforeDelete: (user) => forgetInvitedAddress(user.email) },
    },
    // By default an account can only be deleted within a day of signing in. Google signs people back in
    // without asking them anything, so that would add a detour and no protection.
    session: { freshAge: 0 },
    socialProviders: googleConfigured
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          },
        }
      : {},
    plugins: [nextCookies()],
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

/** Created on first use, so building the app doesn't need a database (Vercel previews have none). */
export function getAuth() {
  return (instance ??= createAuth());
}

export type Session = ReturnType<typeof createAuth>["$Infer"]["Session"];
