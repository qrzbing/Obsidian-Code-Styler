export type LineRange = [number, number];
export type ReferenceLine = LineRange | "...";

export interface ReferenceParameters {
	filePath: string;
	language: string;
	lines?: Array<ReferenceLine>;
}

export type YamlParser = (source: string) => unknown;

interface PassedParameters {
	filePath?: string;
	file?: string;
	path?: string;
	link?: string;
	language?: string;
	lang?: string;
	lines?: string | number;
}

export function normalizeLineEndings(content: string): string {
	return content.replace(/\r\n?/g, "\n");
}

export function parseReferenceParametersWithYaml(source: string, yamlParse: YamlParser): ReferenceParameters {
	const normalizedSource = source
		.replace(/^([^:]+):(.+)\n/, "$1: $2\n")
		.replace(/(?<!")\[\[(.*?)\]\](?!")/, "\"[[$1]]\"");
	const parsed = yamlParse(normalizedSource);
	if (parsed === normalizedSource || parsed === null || typeof parsed !== "object")
		throw Error("YAML Parse Error");
	const passedParameters = parsed as PassedParameters;
	const filePath = passedParameters?.filePath ?? passedParameters?.file ?? passedParameters?.path ?? passedParameters?.link;
	if (typeof filePath === "undefined")
		throw Error("No file specified");
	const referenceParameters: ReferenceParameters = {
		filePath: String(filePath),
		language: passedParameters?.language ?? passedParameters?.lang ?? getLanguageFromPath(String(filePath)),
	};
	if (typeof passedParameters.lines !== "undefined")
		referenceParameters.lines = parseReferenceLines(String(passedParameters.lines));
	return referenceParameters;
}

export function parseReferenceLines(value: string): Array<ReferenceLine> {
	const selection = value.replace(/\s+/g, "");
	if (!selection)
		throw Error(`Invalid line range: ${value}`);
	return selection.split(/(,)/).filter(Boolean).map<ReferenceLine>(range => {
		if (range === ",")
			return "...";
		const match = /^(\d+)(?:-(\d+))?$/.exec(range);
		if (!match)
			throw Error(`Invalid line range: ${range}`);
		const start = Number(match[1]);
		const end = Number(match[2] ?? match[1]);
		if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start)
			throw Error(`Invalid line range: ${range}`);
		return [start, end];
	});
}

export function buildReferenceCopyText(content: string, lines: Array<ReferenceLine>): string {
	const sourceLines = normalizeLineEndings(content).split("\n");
	return lines
		.map(line => line === "..." ? line : sourceLines.slice(line[0] - 1, line[1]).join("\n"))
		.join("\n");
}

export function getLanguageFromPath(filePath: string): string {
	if (filePath.startsWith("[[") && filePath.endsWith("]]"))
		filePath = filePath.slice(2, -2);
	return filePath.slice((filePath.lastIndexOf(".") - 1 >>> 0) + 2);
}
