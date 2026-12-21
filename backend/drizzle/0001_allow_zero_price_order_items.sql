ALTER TABLE "order_items" DROP CONSTRAINT "order_items_unit_price_at_purchase_kobo_positive";
--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_unit_price_at_purchase_kobo_non_negative" CHECK ("order_items"."unit_price_at_purchase_kobo" >= 0);
