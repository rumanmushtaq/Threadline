CREATE TYPE "public"."size_format" AS ENUM('alpha', 'numeric', 'age', 'custom');--> statement-breakpoint
CREATE TYPE "public"."capital_txn_type" AS ENUM('base_set', 'capital_in', 'capital_out', 'stock_purchase', 'sale_income', 'sale_reversal', 'expense', 'expense_reversal');--> statement-breakpoint
CREATE SEQUENCE "public"."stock_batch_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint

ALTER TABLE "product_sizes" ALTER COLUMN "size" TYPE varchar(30) USING "size"::text;--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "size" TYPE varchar(30) USING "size"::text;--> statement-breakpoint
ALTER TABLE "shop_sales" ALTER COLUMN "size" TYPE varchar(30) USING "size"::text;--> statement-breakpoint
DROP TYPE IF EXISTS "public"."size";--> statement-breakpoint

CREATE TABLE "sizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(30) NOT NULL,
	"label" varchar(60) NOT NULL,
	"format" "size_format" DEFAULT 'alpha' NOT NULL,
	"audiences" jsonb DEFAULT '["adult"]'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "sizes_code_unique" ON "sizes" USING btree (lower("code"));--> statement-breakpoint
CREATE INDEX "sizes_format_sort_idx" ON "sizes" USING btree ("format", "sort_order");--> statement-breakpoint
ALTER TABLE "sizes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

INSERT INTO "sizes" ("code", "label", "format", "audiences", "sort_order") VALUES
  ('XS', 'Extra Small', 'alpha', '["kids", "youth"]'::jsonb, 10),
  ('S', 'Small', 'alpha', '["kids", "youth"]'::jsonb, 20),
  ('M', 'Medium', 'alpha', '["kids", "youth", "adult"]'::jsonb, 30),
  ('L', 'Large', 'alpha', '["youth", "adult"]'::jsonb, 40),
  ('XL', 'Extra Large', 'alpha', '["adult"]'::jsonb, 50)
ON CONFLICT DO NOTHING;--> statement-breakpoint

ALTER TABLE "categories" ADD COLUMN "description" varchar(200);--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint

ALTER TABLE "settings" ADD COLUMN "base_capital_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "current_capital_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint

CREATE TABLE "stock_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_number" varchar(20) DEFAULT next_code('STK-', 'stock_batch_number_seq') NOT NULL,
	"product_id" uuid NOT NULL,
	"category_id" uuid,
	"quantity" integer NOT NULL,
	"unit_cost_minor" integer NOT NULL,
	"unit_target_price_minor" integer NOT NULL,
	"total_cost_minor" bigint NOT NULL,
	"supplier" varchar(80),
	"note" varchar(300),
	"size_breakdown" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_batches_batch_number_unique" UNIQUE("batch_number"),
	CONSTRAINT "stock_batches_quantity_positive" CHECK ("stock_batches"."quantity" > 0),
	CONSTRAINT "stock_batches_costs_valid" CHECK ("stock_batches"."unit_cost_minor" >= 0 AND "stock_batches"."unit_target_price_minor" > 0 AND "stock_batches"."total_cost_minor" >= 0)
);--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_batches_product_idx" ON "stock_batches" USING btree ("product_id", "created_at");--> statement-breakpoint
CREATE INDEX "stock_batches_category_idx" ON "stock_batches" USING btree ("category_id", "created_at");--> statement-breakpoint
ALTER TABLE "stock_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE TABLE "capital_transactions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "capital_transactions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"type" "capital_txn_type" NOT NULL,
	"amount_delta_minor" bigint NOT NULL,
	"balance_after_minor" bigint NOT NULL,
	"reference_type" varchar(40),
	"reference_id" varchar(60),
	"description" varchar(300) NOT NULL,
	"note" varchar(300),
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "capital_transactions" ADD CONSTRAINT "capital_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capital_txn_created_idx" ON "capital_transactions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "capital_txn_type_idx" ON "capital_transactions" USING btree ("type", "created_at");--> statement-breakpoint
ALTER TABLE "capital_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE TRIGGER capital_transactions_immutable
  BEFORE UPDATE OR DELETE ON capital_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_history_change();--> statement-breakpoint
CREATE TRIGGER capital_transactions_no_truncate
  BEFORE TRUNCATE ON capital_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_history_change();
