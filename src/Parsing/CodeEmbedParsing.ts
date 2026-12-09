import { LANGUAGE_NAMES, CodeStylerTheme } from "../Settings";
import { applyCodeblockParameters, CodeblockParameters, createCodeblockParameters, splitCodeblockParameters } from "./CodeblockParsing";
import { parseReferenceLines, ReferenceLine } from "./ReferenceParsing";

const nativeTypes = new Set(["md","markdown","mdown","mkd","mkdn","mdwn","rmd","qmd","svg","canvas","base"]);
const plainTypes = new Set(["txt","text","log","csv","tsv"]);
const languages = new Map<string,string | undefined>();

export function codeEmbedLanguage(path: string): string | undefined {
	const extension = path.split(".").pop()?.toLowerCase() ?? "";
	if (nativeTypes.has(extension)) return;
	if (plainTypes.has(extension)) return "text";
	if (!languages.has(extension)) {
		// Obsidian already loads this metadata; importing language-data also bundles its parsers.
		const modes = (window.CodeMirror as unknown as {modeInfo: Array<{name: string, mode: string, ext?: string[]}>}).modeInfo;
		const mode = modes.find(value => value.ext?.includes(extension));
		const language = mode && mode.mode !== "reference" ? (LANGUAGE_NAMES[extension] ? extension : Object.keys(LANGUAGE_NAMES).find(key => LANGUAGE_NAMES[key] === mode.name) ?? mode.mode) : undefined;
		languages.set(extension,language);
	}
	return languages.get(extension);
}

export function codeEmbedTarget(value: string): {path: string, alias: string} | undefined {
	const pipe = value.indexOf("|");
	const path = (pipe < 0 ? value : value.slice(0,pipe)).trim().normalize("NFC");
	if (!path || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(path) || path.includes("#")) return;
	return {path,alias: pipe < 0 ? "" : value.slice(pipe + 1).trim()};
}

export function parseCodeEmbedOptions(alias: string, language: string, theme: CodeStylerTheme): {parameters: CodeblockParameters, lines?: ReferenceLine[]} {
	const parameters = createCodeblockParameters();
	parameters.language = language;
	const tokens = splitCodeblockParameters(alias);
	const first = tokens[0] ?? "";
	const parameter = /^(?:[@#]|(?:title|ref|reference|ln)[:=]|fold(?:[:=]|$)|unwrap(?:[:=]|$)|wrap$|ignore$)/.test(first)
		|| /^(\w+)[:=]/.test(first) && (first.split(/[:=]/)[0] === "hl" || first.split(/[:=]/)[0] in theme.colours.light.highlights.alternativeHighlights);
	if (!parameter) {
		parameters.title = alias;
		return {parameters};
	}
	let lines: ReferenceLine[] | undefined;
	for (const token of tokens) {
		if (token.startsWith("@") || token.startsWith("#")) {
			let value = token.slice(1);
			if (/^(["']).*\1$/.test(value)) value = value.slice(1,-1);
			const selection = parseReferenceLines(value);
			if (token[0] === "@") lines = selection;
			else applyCodeblockParameters("hl:" + value.replace(/\s+/g,""),parameters,theme);
		} else applyCodeblockParameters(token,parameters,theme);
	}
	return {parameters,lines};
}
