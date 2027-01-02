CREATE TABLE "batch_temperature_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_temp_c" numeric(6, 2) NOT NULL,
	"storage_condition" text NOT NULL,
	"temperature_breach" boolean DEFAULT false NOT NULL,
	"note" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batch_temperature_logs_storage_condition_valid" CHECK ("batch_temperature_logs"."storage_condition" IN ('AMBIENT', 'COOL_ROOM', 'CHILLED'))
);
--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "storage_needs" text DEFAULT 'AMBIENT';--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "actual_storage" text;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "pickup_window_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "pickup_window_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "safe_temp_min_c" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "safe_temp_max_c" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "batch_temperature_logs" ADD CONSTRAINT "batch_temperature_logs_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_temperature_logs" ADD CONSTRAINT "batch_temperature_logs_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batch_temperature_logs_batch_id_idx" ON "batch_temperature_logs" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "batch_temperature_logs_batch_recorded_at_idx" ON "batch_temperature_logs" USING btree ("batch_id","recorded_at");--> statement-breakpoint
CREATE INDEX "batch_temperature_logs_breach_idx" ON "batch_temperature_logs" USING btree ("temperature_breach","recorded_at");