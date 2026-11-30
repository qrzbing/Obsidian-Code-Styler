import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
	resolve: {
		alias: {
			obsidian: fileURLToPath(new URL("./tests/obsidian.js", import.meta.url)),
			src: fileURLToPath(new URL("./src", import.meta.url)),
		},
	},
});
