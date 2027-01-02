CREATE TYPE "public"."farmer_storage" AS ENUM('AMBIENT', 'COOL_ROOM', 'CHILLED');--> statement-breakpoint
CREATE TYPE "public"."profile_verification_status" AS ENUM('PENDING', 'VERIFIED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "farmer_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"farm_name" text NOT NULL,
	"phone" text NOT NULL,
	"farm_address" text NOT NULL,
	"storage_available" "farmer_storage" NOT NULL,
	"primary_crops" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"verification_status" "profile_verification_status" DEFAULT 'PENDING' NOT NULL,
	"verification_notes" text,
	"verified_at" timestamp with time zone,
	"verified_by" text,
	"onboarding_completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "farmer_profiles" ADD CONSTRAINT "farmer_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "farmer_profiles" ADD CONSTRAINT "farmer_profiles_verified_by_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "farmer_profiles_verification_status_idx" ON "farmer_profiles" USING btree ("verification_status");