import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
	worker: {
		name: "tienbay",
		compatibilityDate: "2026-08-15",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		triggers: [
			triggers.scheduled({
				schedule: "0 * * * *",
			}),
		],
		env: {
			DB: bindings.d1({
				name: "tienbay",
			}),
			IMAGES: bindings.kv(),
			AI: bindings.ai({}),
			TIMEZONE: bindings.text("Asia/Ho_Chi_Minh"),
			REPORT_HOUR: bindings.text("21"),
			PARSE_MODEL: bindings.text("@cf/google/gemma-4-26b-a4b-it"),
			CATEGORIES: bindings.text("Food,Transport,Shopping,Bills,Health,Entertainment,Transfer,Income,Other"),
			IMAGE_RETENTION_DAYS: bindings.text("90"),
		},
	},
});
