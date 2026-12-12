import js from "@eslint/js";
import typescript from "@typescript-eslint/eslint-plugin";
import parser from "@typescript-eslint/parser";
import json from "eslint-plugin-json";

export default [
	{ignores: ["node_modules/**", "main.js", "quartz/dist/**", "**/*.md"]},
	{
		files: ["**/*.ts"],
		languageOptions: {parser, ecmaVersion: "latest", sourceType: "module"},
		plugins: {"@typescript-eslint": typescript},
		rules: {
			...js.configs.recommended.rules,
			...typescript.configs["eslint-recommended"].overrides[0].rules,
			...typescript.configs.recommended.rules,
			indent: ["error", "tab"],
			"linebreak-style": ["error", "unix"],
			quotes: ["error", "double"],
			semi: ["error", "always"],
			"@typescript-eslint/no-unused-vars": ["error", {
				argsIgnorePattern: "^_",
				varsIgnorePattern: "^_",
				caughtErrorsIgnorePattern: "^_",
			}],
		},
	},
	json.configs.recommended,
];
