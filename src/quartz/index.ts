import { createRehypeReferencePlugin, createRemarkReferencePlugin } from "./reference";
import quartzStyles from "./styles.css";
import {
	CodeStylerQuartzOptions,
	DEFAULT_QUARTZ_OPTIONS,
	QuartzBuildCtx,
	QuartzTransformerPlugin,
} from "./types";

export type { CodeStylerQuartzOptions, LanguageTagDisplay } from "./types";
export { DEFAULT_QUARTZ_OPTIONS } from "./types";

function buildAlternativeHighlightCss(alternativeHighlights: Record<string, string>): string {
	const rules = Object.entries(alternativeHighlights)
		.filter(([name, colour]) => Boolean(name.trim()) && Boolean(colour.trim()))
		.map(([name, colour]) => {
			const slug = name.replace(/\s+/g, "-").toLowerCase().replace(/[^a-z0-9_-]/g, "");
			if (!slug)
				return "";
			return `figure[data-code-styler-reference] pre > code[data-code-styler-code] > [data-line][data-code-styler-hl-${slug}] { background-color: ${colour}; border-left: 3px solid ${colour}; }`;
		})
		.filter(Boolean);

	if (rules.length === 0)
		return "";
	return `\n@layer quartz-base {\n\t${rules.join("\n\t")}\n}\n`;
}

export const CodeStyler: QuartzTransformerPlugin<Partial<CodeStylerQuartzOptions>> = (userOpts) => {
	const options: CodeStylerQuartzOptions = {
		...DEFAULT_QUARTZ_OPTIONS,
		...userOpts,
		alternativeHighlights: {
			...DEFAULT_QUARTZ_OPTIONS.alternativeHighlights,
			...(userOpts?.alternativeHighlights ?? {}),
		},
	};

	const combinedCss = quartzStyles + buildAlternativeHighlightCss(options.alternativeHighlights);

	return {
		name: "CodeStyler",
		markdownPlugins(ctx: QuartzBuildCtx) {
			return [createRemarkReferencePlugin(ctx, options)];
		},
		htmlPlugins() {
			return [createRehypeReferencePlugin(options)];
		},
		externalResources() {
			return {
				css: [
					{
						content: combinedCss,
						inline: true,
					},
				],
			};
		},
	};
};

export default CodeStyler;
