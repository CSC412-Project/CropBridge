CREATE TABLE "distributor_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"business_name" text NOT NULL,
	"phone" text NOT NULL,
	"warehouse_address" text NOT NULL,
	"coverage_lgas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"storage_capacity" "farmer_storage" NOT NULL,
	"verification_status" "profile_verification_status" DEFAULT 'PENDING' NOT NULL,
	"verification_notes" text,
	"verified_at" timestamp with time zone,
	"verified_by" text,
	"onboarding_completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "distributor_profiles" ADD CONSTRAINT "distributor_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "distributor_profiles" ADD CONSTRAINT "distributor_profiles_verified_by_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "distributor_profiles_verification_status_idx" ON "distributor_profiles" USING btree ("verification_status");