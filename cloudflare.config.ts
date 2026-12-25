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
			TIMEZONE: bindings.text("Asia/Ho_Chi_Minh"),
			REPORT_HOUR: bindings.text("21"),
			PARSE_MODEL: bindings.text("@cf/google/gemma-4-26b-a4b-it"),
			CATEGORIES: bindings.text("Food,Transport,Shopping,Bills,Health,Entertainment,Transfer,Income,Other"),
			IMAGE_RETENTION_DAYS: bindings.text("90"),
			DB: bindings.d1({
				name: "tienbay",
				id: "2e9b11a7-2045-458f-8d21-c4e7da18cdae",
			}),
			IMAGES: bindings.kv({
				id: "e8d44f9255b845f5ae324b97ba203f9d",
			}),
			AI: bindings.ai({}),
		},
	},
});
