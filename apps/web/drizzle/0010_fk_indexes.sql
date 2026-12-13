CREATE INDEX IF NOT EXISTS "campaign_members_character_idx" ON "campaign_members" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_log_session_idx" ON "event_log" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memory_facts_session_idx" ON "memory_facts" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "messages_session_idx" ON "messages" USING btree ("session_id");
