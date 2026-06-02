CREATE TABLE IF NOT EXISTS "subjects" (
	"id" integer PRIMARY KEY NOT NULL,
	"payload" text NOT NULL,
	"related_ids" text DEFAULT '[]' NOT NULL,
	"fetched_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "games" (
	"id" text PRIMARY KEY NOT NULL,
	"subject_id" integer NOT NULL,
	"filters" text NOT NULL,
	"used_hints" text DEFAULT '[]' NOT NULL,
	"hint_deck" text DEFAULT '[]' NOT NULL,
	"asked" text DEFAULT '[]' NOT NULL,
	"score" integer DEFAULT 20 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "games_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "games_status_check" CHECK ("status" IN ('pending', 'success', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "subjects" ALTER COLUMN "fetched_at" TYPE bigint;
--> statement-breakpoint
ALTER TABLE "subjects" ALTER COLUMN "expires_at" TYPE bigint;
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "hint_deck" text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "score" integer DEFAULT 20 NOT NULL;
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "status" SET DEFAULT 'pending';
--> statement-breakpoint
UPDATE "games" SET "status" = 'pending' WHERE "status" IS NULL;
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "status" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "created_at" TYPE bigint;
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "updated_at" TYPE bigint;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conrelid = 'games'::regclass
			AND contype = 'f'
			AND conkey = ARRAY[
				(SELECT attnum FROM pg_attribute WHERE attrelid = 'games'::regclass AND attname = 'subject_id')
			]
	) THEN
		ALTER TABLE "games" ADD CONSTRAINT "games_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE no action ON UPDATE no action;
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conrelid = 'games'::regclass
			AND conname = 'games_status_check'
	) THEN
		ALTER TABLE "games" ADD CONSTRAINT "games_status_check" CHECK ("status" IN ('pending', 'success', 'failed'));
	END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "games_subject_id_idx" ON "games" USING btree ("subject_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subjects_expires_at_idx" ON "subjects" USING btree ("expires_at");
