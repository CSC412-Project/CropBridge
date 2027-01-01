ALTER TYPE "public"."user_role" ADD VALUE 'ADMIN';--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "is_suspended" boolean DEFAULT false NOT NULL;
