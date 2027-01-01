ALTER TABLE "beneficiaries" ADD CONSTRAINT "beneficiaries_id_will_unique" UNIQUE("id","will_id");--> statement-breakpoint
ALTER TABLE "bequests" DROP CONSTRAINT "bequests_beneficiary_id_beneficiaries_id_fk";--> statement-breakpoint
ALTER TABLE "bequests" ADD CONSTRAINT "bequests_beneficiary_same_will_fk" FOREIGN KEY ("beneficiary_id","will_id") REFERENCES "public"."beneficiaries"("id","will_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_value_kes_nonnegative" CHECK ("assets"."value_kes" IS NULL OR "assets"."value_kes" >= 0);--> statement-breakpoint
ALTER TABLE "bequests" ADD CONSTRAINT "bequests_share_bps_range" CHECK ("bequests"."share_percentage_bps" IS NULL OR "bequests"."share_percentage_bps" BETWEEN 1 AND 10000);--> statement-breakpoint
ALTER TABLE "bequests" ADD CONSTRAINT "bequests_pecuniary_amount_positive" CHECK ("bequests"."pecuniary_amount_kes" IS NULL OR "bequests"."pecuniary_amount_kes" > 0);--> statement-breakpoint
ALTER TABLE "bequests" ADD CONSTRAINT "bequests_residuary_has_share" CHECK ("bequests"."kind" <> 'residuary' OR "bequests"."share_percentage_bps" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "bequests" ADD CONSTRAINT "bequests_pecuniary_has_amount" CHECK ("bequests"."kind" <> 'pecuniary' OR "bequests"."pecuniary_amount_kes" IS NOT NULL);
