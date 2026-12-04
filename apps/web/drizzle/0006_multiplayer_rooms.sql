ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "room_code" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "room_channel_secret" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "room_paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "turn_lock_owner_guest_id" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "turn_lock_actor_id" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "turn_lock_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "state_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "campaigns_room_code_uidx" ON "campaigns" USING btree ("room_code") WHERE "room_code" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD COLUMN IF NOT EXISTS "actor_id" text;--> statement-breakpoint
ALTER TABLE "campaign_members" ADD COLUMN IF NOT EXISTS "display_name" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_members_campaign_actor_uidx" ON "campaign_members" USING btree ("campaign_id","actor_id") WHERE "actor_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "room_action_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL REFERENCES "campaigns"("id") ON DELETE cascade,
	"guest_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "room_action_queue_campaign_created_idx" ON "room_action_queue" USING btree ("campaign_id","created_at");--> statement-breakpoint
ALTER TABLE "room_action_queue" ENABLE ROW LEVEL SECURITY;
