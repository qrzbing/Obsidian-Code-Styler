import { LANGUAGE_NAMES, CodeStylerTheme } from "../Settings";
import { CodeblockParameters } from "./CodeblockParsing";
import { ReferenceLine } from "./ReferenceParsing";
import { Reference } from "./ReferenceParsing";
import {
	NATIVE_EMBED_EXTENSIONS,
	PLAIN_EMBED_EXTENSIONS,
	codeEmbedTarget,
	parseCodeEmbedOptionsCore,
} from "../core/EmbedParams";

export { codeEmbedTarget };

const languages = new Map<string,string | undefined>();

export function codeEmbedLanguage(path: string): string | undefined {
	const extension = path.split(".").pop()?.toLowerCase() ?? "";
	if (NATIVE_EMBED_EXTENSIONS.has(extension)) return;
	if (PLAIN_EMBED_EXTENSIONS.has(extension)) return "text";
	if (!languages.has(extension)) {
		// Obsidian already loads this metadata; importing language-data also bundles its parsers.
		const modes = (window.CodeMirror as unknown as {modeInfo: Array<{name: string, mode: string, ext?: string[]}>}).modeInfo;
		const mode = modes.find(value => value.ext?.includes(extension));
		const language = mode && mode.mode !== "reference" ? (LANGUAGE_NAMES[extension] ? extension : Object.keys(LANGUAGE_NAMES).find(key => LANGUAGE_NAMES[key] === mode.name) ?? mode.mode) : undefined;
		languages.set(extension,language);
	}
	return languages.get(extension);
}

export function parseCodeEmbedOptions(alias: string, language: string, theme: CodeStylerTheme): {parameters: CodeblockParameters, lines?: ReferenceLine[]} {
	const alternativeNames = new Set(Object.keys(theme.colours.light.highlights.alternativeHighlights));
	return parseCodeEmbedOptionsCore<Reference>(alias, language, alternativeNames);
}
