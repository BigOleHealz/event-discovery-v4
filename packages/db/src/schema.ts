import { relations } from "drizzle-orm";
import {
  boolean,
  geometry,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** WGS84 point. Drizzle maps it to `{ x: lng, y: lat }`. */
const point = (name: string) => geometry(name, { type: "point", mode: "xy", srid: 4326 });

// ---------------------------------------------------------------------------
// Auth (Better Auth core tables; field names must match Better Auth's schema)
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** Optional home point used when browser location is unavailable. */
  homeLocation: point("home_location"),
  ...timestamps,
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  color: text("color").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const sourceKind = pgEnum("source_kind", [
  "api",
  "ical",
  "rss",
  "jsonld",
  "html",
  "stagehand",
  "seed",
]);

/** One row per place events come from. `enabled = false` is the kill switch. */
export const sources = pgTable("sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: sourceKind("kind").notNull(),
  baseUrl: text("base_url"),
  enabled: boolean("enabled").notNull().default(true),
  /** Adapter-specific settings, e.g. calendar ids or a venue's events URL. */
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastStatus: text("last_status"),
  lastEventCount: integer("last_event_count"),
  ...timestamps,
});

export const venues = pgTable(
  "venues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    address: text("address"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    location: point("location"),
    geocodedAt: timestamp("geocoded_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("venues_location_gix").using("gist", t.location),
    uniqueIndex("venues_name_address_uq").on(t.name, t.address),
  ],
);

/** `unlisted`: its sources stopped listing it. Set by the import, never by a source. Kept so RSVPs and invites survive. */
export const eventStatus = pgEnum("event_status", ["scheduled", "cancelled", "postponed", "unlisted"]);

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    /** Short description shown in the detail panel (written or summarised, not copied). */
    description: text("description"),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    venueId: uuid("venue_id").references(() => venues.id, { onDelete: "set null" }),
    /** Copied from the venue so map queries need no join. */
    location: point("location").notNull(),
    url: text("url"),
    imageUrl: text("image_url"),
    priceMin: numeric("price_min", { precision: 10, scale: 2 }),
    priceMax: numeric("price_max", { precision: 10, scale: 2 }),
    currency: text("currency"),
    status: eventStatus("status").notNull().default("scheduled"),
    /** Normalised venue + start + title key used to merge the same event from two sources. */
    dedupeKey: text("dedupe_key").notNull(),
    ...timestamps,
  },
  (t) => [
    index("events_location_gix").using("gist", t.location),
    index("events_starts_at_idx").on(t.startsAt),
    index("events_category_idx").on(t.categoryId),
    uniqueIndex("events_dedupe_key_uq").on(t.dedupeKey),
  ],
);

/** Where each event was seen. One event can come from several sources. */
export const eventSources = pgTable(
  "event_sources",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    sourceUrl: text("source_url"),
    raw: jsonb("raw"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sourceId, t.externalId] }),
    index("event_sources_event_idx").on(t.eventId),
  ],
);

/** Who plays at an event, as each of its sources tells it. Rewritten by every import. */
export const eventArtists = pgTable(
  "event_artists",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    /** `artistKey(name)`: names are only ever compared by this. */
    artistKey: text("artist_key").notNull(),
    name: text("name").notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.sourceId, t.artistKey] }), index("event_artists_key_idx").on(t.artistKey)],
);

// ---------------------------------------------------------------------------
// People: preferences, invites, RSVPs
// ---------------------------------------------------------------------------

export const userCategoryPrefs = pgTable(
  "user_category_prefs",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.categoryId] })],
);

/** Artists the user likes. `artistKey` matches the one in `event_artists`. */
export const userArtists = pgTable(
  "user_artists",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    artistKey: text("artist_key").notNull(),
    name: text("name").notNull(),
    /** Where it came from. Only "picked" (typed or chosen by the user) for now. */
    origin: text("origin").notNull().default("picked"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.artistKey] })],
);

export const inviteChannel = pgEnum("invite_channel", ["email", "sms", "link"]);

/**
 * An invite to the app (eventId null) or to a specific event. `token` goes in
 * the tracked link. SMS invites sent through the phone's share sheet have no
 * known recipient, so `recipient` is nullable.
 */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
    /** The event's title when the invite was made. Still set after the event is deleted, when `eventId` turns null. */
    eventTitle: text("event_title"),
    channel: inviteChannel("channel").notNull(),
    recipient: text("recipient"),
    /** Null while a link is only prepared. Such a link is not counted, and is reused until it is shared. */
    sharedAt: timestamp("shared_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedUserId: text("accepted_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invites_inviter_idx").on(t.inviterId), index("invites_event_idx").on(t.eventId)],
);

/**
 * When each invite email of the last day was sent, and nothing about whose it was. Deleting an account
 * removes its invites, so the site's daily limit is counted from here instead.
 */
export const inviteEmailSends = pgTable(
  "invite_email_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invite_email_sends_sent_at_idx").on(t.sentAt)],
);

export const rsvpStatus = pgEnum("rsvp_status", ["going", "interested"]);

/**
 * "I'm going" / "interested". When `inviteId` is set, the RSVP counts toward
 * the inviter's "people brought" for that event.
 */
export const rsvps = pgTable(
  "rsvps",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    status: rsvpStatus("status").notNull(),
    inviteId: uuid("invite_id").references(() => invites.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.eventId] }),
    index("rsvps_event_idx").on(t.eventId),
    index("rsvps_invite_idx").on(t.inviteId),
  ],
);

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const eventsRelations = relations(events, ({ one, many }) => ({
  category: one(categories, { fields: [events.categoryId], references: [categories.id] }),
  venue: one(venues, { fields: [events.venueId], references: [venues.id] }),
  sources: many(eventSources),
  rsvps: many(rsvps),
}));

export const eventSourcesRelations = relations(eventSources, ({ one }) => ({
  event: one(events, { fields: [eventSources.eventId], references: [events.id] }),
  source: one(sources, { fields: [eventSources.sourceId], references: [sources.id] }),
}));

export const invitesRelations = relations(invites, ({ one }) => ({
  inviter: one(user, { fields: [invites.inviterId], references: [user.id] }),
  event: one(events, { fields: [invites.eventId], references: [events.id] }),
}));

export const rsvpsRelations = relations(rsvps, ({ one }) => ({
  user: one(user, { fields: [rsvps.userId], references: [user.id] }),
  event: one(events, { fields: [rsvps.eventId], references: [events.id] }),
  invite: one(invites, { fields: [rsvps.inviteId], references: [invites.id] }),
}));

