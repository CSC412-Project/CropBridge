ALTER TABLE "user" ALTER COLUMN "verification_status" SET DEFAULT 'PENDING';--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "verification_notes" SET DEFAULT null;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "suspension_reason" text;