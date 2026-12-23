CREATE TABLE "event_artists" (
	"event_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"artist_key" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "event_artists_event_id_source_id_artist_key_pk" PRIMARY KEY("event_id","source_id","artist_key")
);
--> statement-breakpoint
CREATE TABLE "user_artists" (
	"user_id" text NOT NULL,
	"artist_key" text NOT NULL,
	"name" text NOT NULL,
	"origin" text DEFAULT 'picked' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_artists_user_id_artist_key_pk" PRIMARY KEY("user_id","artist_key")
);
--> statement-breakpoint
ALTER TABLE "event_artists" ADD CONSTRAINT "event_artists_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_artists" ADD CONSTRAINT "event_artists_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_artists" ADD CONSTRAINT "user_artists_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_artists_key_idx" ON "event_artists" USING btree ("artist_key");