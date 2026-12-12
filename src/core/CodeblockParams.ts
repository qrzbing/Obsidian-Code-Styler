import type { ReferenceLine } from "./ReferenceParams";

export interface Highlights {
	lineNumbers: Array<number>;
	plainText: Array<string>;
	regularExpressions: Array<RegExp>;
}

export interface CoreCodeblockParameters<TExternal = unknown> {
	language: string;
	title: string;
	reference: string;
	fold: {
		enabled: boolean;
		placeholder: string;
	};
	lineNumbers: {
		alwaysEnabled: boolean;
		alwaysDisabled: boolean;
		offset: number;
	};
	lineUnwrap: {
		alwaysEnabled: boolean;
		alwaysDisabled: boolean;
		activeWrap: boolean;
	};
	highlights: {
		default: Highlights;
		alternative: Record<string, Highlights>;
	};
	ignore: boolean;
	externalReference?: TExternal;
	referenceLines?: Array<ReferenceLine>;
}

export interface HighlightMatches {
	default: boolean;
	alternatives: Array<string>;
}

export function createCodeblockParameters<TExternal = unknown>(): CoreCodeblockParameters<TExternal> {
	return {
		language: "",
		title: "",
		reference: "",
		fold: {
			enabled: false,
			placeholder: "",
		},
		lineNumbers: {
			alwaysEnabled: false,
			alwaysDisabled: false,
			offset: 0,
		},
		lineUnwrap: {
			alwaysEnabled: false,
			alwaysDisabled: false,
			activeWrap: false,
		},
		highlights: {
			default: {
				lineNumbers: [],
				plainText: [],
				regularExpressions: [],
			},
			alternative: {},
		},
		ignore: false,
	};
}

export function parseCodeblockParametersCore<TExternal = unknown>(
	parameterLine: string,
	alternativeHighlightNames: ReadonlySet<string> = new Set(),
): CoreCodeblockParameters<TExternal> {
	const codeblockParameters = createCodeblockParameters<TExternal>();

	if (parameterLine.startsWith("```"))
		parameterLine = parameterLine.replace(/^```+(?=[^`]|$)/, "");
	else if (parameterLine.startsWith("~~~"))
		parameterLine = parameterLine.replace(/^~~~+(?=[^~]|$)/, "");
	else
		return codeblockParameters;

	const rmdMatch = /^\{(.+)\} *$/.exec(parameterLine);
	if (rmdMatch)
		parameterLine = rmdMatch[1];

	const languageBreak = parameterLine.indexOf(" ");
	codeblockParameters.language = parameterLine.slice(0, (languageBreak !== -1) ? languageBreak : parameterLine.length).toLowerCase();
	codeblockParameters.lineNumbers.alwaysEnabled = codeblockParameters.language === "reference";
	if (languageBreak === -1)
		return codeblockParameters;
	parameterLine = parameterLine.slice(languageBreak + 1);
	if (rmdMatch)
		parameterLine = "title:" + parameterLine;

	return applyCodeblockParametersCore(parameterLine, codeblockParameters, alternativeHighlightNames);
}

export function splitCodeblockParameters(value: string): string[] {
	const tokens: string[] = [];
	let index = 0;
	while (index < value.length) {
		if (/\s/.test(value[index])) { index++; continue; }
		const start = index;
		const link = /^(?:ref|reference|title)[:=](\[\[|\[)/.exec(value.slice(index));
		if (link) {
			let end = -1;
			if (link[1] === "[[") {
				const close = value.indexOf("]]", index + link[0].length);
				if (close >= 0) end = close + 2;
			} else {
				const open = value.indexOf("](", index + link[0].length);
				if (open >= 0) {
					let depth = 1, cursor = open + 2;
					for (; cursor < value.length && depth; cursor++) {
						if (value[cursor] === "\\") cursor++;
						else if (value[cursor] === "(") depth++;
						else if (value[cursor] === ")") depth--;
					}
					if (!depth) end = cursor;
				}
			}
			if (end >= 0) { tokens.push(value.slice(start, end)); index = end; continue; }
		}
		let quote = "";
		for (; index < value.length; index++) {
			const character = value[index];
			if (quote) { if (character === quote) quote = ""; }
			else if (character === "\"" || character === "'") quote = character;
			else if (/\s/.test(character)) break;
		}
		tokens.push(value.slice(start, index));
	}
	return tokens;
}

export function applyCodeblockParametersCore<TExternal = unknown>(
	value: string,
	parameters: CoreCodeblockParameters<TExternal>,
	alternativeHighlightNames: ReadonlySet<string> = new Set(),
): CoreCodeblockParameters<TExternal> {
	splitCodeblockParameters(value).forEach(token =>
		parseCodeblockParameterString(token.replace(/(?:^,|,$)/g, ""), parameters, alternativeHighlightNames),
	);
	return parameters;
}

function parseCodeblockParameterString<TExternal>(
	parameterString: string,
	codeblockParameters: CoreCodeblockParameters<TExternal>,
	alternativeHighlightNames: ReadonlySet<string>,
): void {
	if (parameterString === "ignore")
		codeblockParameters.ignore = true;
	else if (/^title[:=]/.test(parameterString))
		manageTitle(parameterString, codeblockParameters);
	else if (/^ref[:=]/.test(parameterString) || /^reference[:=]/.test(parameterString))
		manageReference(parameterString, codeblockParameters);
	else if (/^fold[:=]?/.test(parameterString))
		manageFolding(parameterString, codeblockParameters);
	else if (/^ln[:=]/.test(parameterString))
		manageLineNumbering(parameterString, codeblockParameters);
	else if (/^unwrap[:=]?/.test(parameterString) || parameterString === "wrap")
		manageWrapping(parameterString, codeblockParameters);
	else
		addHighlights(parameterString, codeblockParameters, alternativeHighlightNames);
}

function manageTitle<TExternal>(parameterString: string, codeblockParameters: CoreCodeblockParameters<TExternal>) {
	const titleMatch = /^(["']?)(.*?)\1$/.exec(parameterString.slice("title:".length));
	if (titleMatch)
		codeblockParameters.title = titleMatch[2].trim();
	parameterString = parameterString.slice("title:".length);
	const linkInfo = manageLink(parameterString);
	if (linkInfo) {
		codeblockParameters.title = linkInfo.title;
		codeblockParameters.reference = linkInfo.reference;
	}
}

function manageReference<TExternal>(parameterString: string, codeblockParameters: CoreCodeblockParameters<TExternal>) {
	parameterString = parameterString.slice(((/^ref[:=]/.test(parameterString)) ? "ref:" : "reference:").length);
	const linkInfo = manageLink(parameterString);
	if (linkInfo) {
		codeblockParameters.reference = linkInfo.reference;
		if (codeblockParameters.title === "")
			codeblockParameters.title = linkInfo.title;
	}
}

export function manageLink(parameterString: string): { title: string; reference: string } | undefined {
	const refWikiMatch = /\[\[([^\]|\r\n]+?)(?:\|([^\]|\r\n]+?))?\]\]/.exec(parameterString);
	const refMdMatch = /\[(.*?)\]\((.+)\)/.exec(parameterString);
	const urlMatch = /^(["']?)(https?:\/\/.*)\1$/.exec(parameterString);
	let title = "";
	let reference = "";
	if (refWikiMatch) {
		title = refWikiMatch[2] ? refWikiMatch[2].trim() : refWikiMatch[1].trim();
		reference = refWikiMatch[1].trim();
	} else if (refMdMatch) {
		title = refMdMatch[1].trim();
		reference = refMdMatch[2].trim();
	} else if (urlMatch) {
		title = "URL";
		reference = urlMatch[2].trim();
	} else
		return;
	return { title, reference };
}

function manageFolding<TExternal>(parameterString: string, codeblockParameters: CoreCodeblockParameters<TExternal>) {
	if (parameterString === "fold") {
		codeblockParameters.fold = {
			enabled: true,
			placeholder: "",
		};
	} else {
		const foldPlaceholderMatch = /^(["']?)(.*?)\1$/.exec(parameterString.slice("fold:".length));
		if (foldPlaceholderMatch) {
			codeblockParameters.fold = {
				enabled: true,
				placeholder: foldPlaceholderMatch[2].trim(),
			};
		}
	}
}

function manageLineNumbering<TExternal>(parameterString: string, codeblockParameters: CoreCodeblockParameters<TExternal>) {
	parameterString = parameterString.slice("ln:".length);
	if (/^\d+$/.test(parameterString)) {
		codeblockParameters.lineNumbers = {
			alwaysEnabled: true,
			alwaysDisabled: false,
			offset: parseInt(parameterString) - 1,
		};
	} else if (parameterString.toLowerCase() === "true") {
		codeblockParameters.lineNumbers = {
			alwaysEnabled: true,
			alwaysDisabled: false,
			offset: 0,
		};
	} else if (parameterString.toLowerCase() === "false") {
		codeblockParameters.lineNumbers = {
			alwaysEnabled: false,
			alwaysDisabled: true,
			offset: 0,
		};
	}
}

function manageWrapping<TExternal>(parameterString: string, codeblockParameters: CoreCodeblockParameters<TExternal>) {
	if (parameterString === "wrap") {
		codeblockParameters.lineUnwrap = {
			alwaysEnabled: false,
			alwaysDisabled: true,
			activeWrap: false,
		};
	} else if (parameterString === "unwrap") {
		codeblockParameters.lineUnwrap = {
			alwaysEnabled: true,
			alwaysDisabled: false,
			activeWrap: false,
		};
	} else {
		parameterString = parameterString.slice("unwrap:".length);
		if (parameterString.toLowerCase() === "inactive") {
			codeblockParameters.lineUnwrap = {
				alwaysEnabled: true,
				alwaysDisabled: false,
				activeWrap: true,
			};
		} else if (parameterString.toLowerCase() === "true") {
			codeblockParameters.lineUnwrap = {
				alwaysEnabled: true,
				alwaysDisabled: false,
				activeWrap: false,
			};
		} else if (parameterString.toLowerCase() === "false") {
			codeblockParameters.lineUnwrap = {
				alwaysEnabled: false,
				alwaysDisabled: true,
				activeWrap: false,
			};
		}
	}
}

function addHighlights<TExternal>(
	parameterString: string,
	codeblockParameters: CoreCodeblockParameters<TExternal>,
	alternativeHighlightNames: ReadonlySet<string>,
) {
	const highlightMatch = /^(\w+)[:=](.+)$/.exec(parameterString);
	if (highlightMatch) {
		if (highlightMatch[1] === "hl")
			codeblockParameters.highlights.default = parseHighlightedLines(highlightMatch[2]);
		else if (alternativeHighlightNames.has(highlightMatch[1]))
			codeblockParameters.highlights.alternative[highlightMatch[1]] = parseHighlightedLines(highlightMatch[2]);
	} else if (/^{[\d-,]+}$/.test(parameterString))
		codeblockParameters.highlights.default = parseHighlightedLines(parameterString.slice(1, -1));
}

export function parseHighlightedLines(highlightedLinesString: string): Highlights {
	const highlightRules = highlightedLinesString.split(",");
	const lineNumbers: Set<number> = new Set();
	const plainText: Set<string> = new Set();
	const regularExpressions: Set<RegExp> = new Set();
	highlightRules.forEach(highlightRule => {
		if (/\d+-\d+/.test(highlightRule)) {
			const [start, end] = highlightRule.split("-").map(num => parseInt(num));
			if (start && end && start <= end)
				Array.from({ length: end - start + 1 }, (_, num) => num + start).forEach(lineNumber => lineNumbers.add(lineNumber));
		} else if (/^\/(.*)\/$/.test(highlightRule)) {
			try {
				regularExpressions.add(new RegExp(highlightRule.replace(/^\/(.*)\/$/, "$1")));
			} catch {
				// pass
			}
		} else if (/".*"/.test(highlightRule))
			plainText.add(highlightRule.substring(1, highlightRule.length - 1));
		else if (/'.*'/.test(highlightRule))
			plainText.add(highlightRule.substring(1, highlightRule.length - 1));
		else if (/\D/.test(highlightRule))
			plainText.add(highlightRule);
		else if (/\d+/.test(highlightRule))
			lineNumbers.add(parseInt(highlightRule));
	});
	return {
		lineNumbers: [...lineNumbers],
		plainText: [...plainText],
		regularExpressions: [...regularExpressions],
	};
}

export function isLanguageIgnored(language: string, excludedLanguagesString: string): boolean {
	return parseRegexExcludedLanguages(excludedLanguagesString).some(regexExcludedLanguage => regexExcludedLanguage.test(language));
}

export function parseRegexExcludedLanguages(excludedLanguagesString: string): Array<RegExp> {
	return excludedLanguagesString.split(",").map(regexLanguage => new RegExp(`^${regexLanguage.trim().replace(/\*/g, ".+")}$`, "i"));
}

export function getHighlightMatches<TExternal>(
	codeblockParameters: CoreCodeblockParameters<TExternal>,
	lineNumber: number,
	line: string,
): HighlightMatches {
	const effectiveLineNumber = lineNumber + codeblockParameters.lineNumbers.offset;
	const defaultMatch = matchesHighlights(codeblockParameters.highlights.default, effectiveLineNumber, line);
	const alternatives: Array<string> = [];
	Object.entries(codeblockParameters.highlights.alternative).forEach(([alternativeHighlight, highlightedLines]) => {
		if (matchesHighlights(highlightedLines, effectiveLineNumber, line))
			alternatives.push(alternativeHighlight.replace(/\s+/g, "-").toLowerCase());
	});
	return { default: defaultMatch, alternatives };
}

function matchesHighlights(highlights: Highlights, effectiveLineNumber: number, line: string): boolean {
	return (
		highlights.lineNumbers.includes(effectiveLineNumber) ||
		highlights.plainText.some(text => line.indexOf(text) > -1) ||
		highlights.regularExpressions.some(regExp => regExp.test(line))
	);
}

export function isLineNumberingEnabled<TExternal>(
	codeblockParameters: CoreCodeblockParameters<TExternal>,
	defaultEnabled: boolean,
): boolean {
	return (defaultEnabled && !codeblockParameters.lineNumbers.alwaysDisabled) || codeblockParameters.lineNumbers.alwaysEnabled;
}
