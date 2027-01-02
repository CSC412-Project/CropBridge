ALTER TABLE "batches" ADD COLUMN "is_flagged" boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "flag_reason" text;