CREATE TABLE "invite_email_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "invite_email_sends_sent_at_idx" ON "invite_email_sends" USING btree ("sent_at");