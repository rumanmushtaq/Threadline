ALTER TYPE "public"."image_kind" ADD VALUE 'cutout';--> statement-breakpoint
ALTER TABLE "ai_generation_jobs" ADD COLUMN "mode" varchar(10) DEFAULT 'full' NOT NULL;