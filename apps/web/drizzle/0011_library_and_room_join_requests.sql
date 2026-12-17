ALTER TABLE "adventure_packs" ADD COLUMN IF NOT EXISTS "owner_user_id" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "adventure_packs_user_updated_idx" ON "adventure_packs" USING btree ("owner_user_id","updated_at") WHERE "owner_user_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "saved_characters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_guest_id" text NOT NULL,
	"owner_user_id" text,
	"name" text NOT NULL,
	"class_id" text NOT NULL,
	"species_id" text,
	"level" integer DEFAULT 1 NOT NULL,
	"sheet" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saved_characters_guest_updated_idx" ON "saved_characters" USING btree ("owner_guest_id","updated_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saved_characters_user_updated_idx" ON "saved_characters" USING btree ("owner_user_id","updated_at") WHERE "owner_user_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "room_join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"guest_id" text NOT NULL,
	"user_id" text,
	"display_name" text,
	"saved_character_id" uuid,
	"character_snapshot" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_join_requests" ADD CONSTRAINT "room_join_requests_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "room_join_requests_campaign_guest_pending_uidx" ON "room_join_requests" USING btree ("campaign_id","guest_id") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "room_join_requests_campaign_status_idx" ON "room_join_requests" USING btree ("campaign_id","status","created_at");--> statement-breakpoint
ALTER TABLE "saved_characters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "room_join_requests" ENABLE ROW LEVEL SECURITY;
