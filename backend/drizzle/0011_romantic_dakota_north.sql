ALTER TABLE "products" ADD COLUMN "nutritional_notes" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "culinary_uses" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "peak_seasons" integer[] DEFAULT '{}';--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "season_type" text DEFAULT 'year_round';--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "sourcing_notes" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_alt" text;