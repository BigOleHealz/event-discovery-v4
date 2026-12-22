ALTER TABLE "invites" ADD COLUMN "event_title" text;--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "shared_at" timestamp with time zone;--> statement-breakpoint
-- Every invite so far was made at the moment it was sent.
UPDATE "invites" SET "shared_at" = "created_at";--> statement-breakpoint
UPDATE "invites" SET "event_title" = "events"."title" FROM "events" WHERE "events"."id" = "invites"."event_id";
