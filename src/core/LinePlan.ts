import { CoreCodeblockParameters, getHighlightMatches } from "./CodeblockParams";

export type DisplayRow =
	| {
		kind: "line";
		sourceLineNumber: number;
		displayLineNumber: number;
		defaultHighlight: boolean;
		alternativeHighlights: Array<string>;
	}
	| {
		kind: "ellipsis";
	};

export function buildDisplayRows<TExternal>(
	sourceLines: Array<string>,
	parameters: CoreCodeblockParameters<TExternal>,
): Array<DisplayRow> {
	const rows: Array<DisplayRow> = [];
	if (parameters.referenceLines) {
		for (const item of parameters.referenceLines) {
			if (item === "...") {
				rows.push({ kind: "ellipsis" });
				continue;
			}
			const [start, end] = item;
			const lastLine = Math.min(end, sourceLines.length);
			for (let lineNumber = start; lineNumber <= lastLine; lineNumber++) {
				const matches = getHighlightMatches(parameters, lineNumber, sourceLines[lineNumber - 1] ?? "");
				rows.push({
					kind: "line",
					sourceLineNumber: lineNumber,
					displayLineNumber: lineNumber + parameters.lineNumbers.offset,
					defaultHighlight: matches.default,
					alternativeHighlights: matches.alternatives,
				});
			}
		}
		return rows;
	}

	for (let index = 0; index < sourceLines.length; index++) {
		const lineNumber = index + 1;
		const matches = getHighlightMatches(parameters, lineNumber, sourceLines[index]);
		rows.push({
			kind: "line",
			sourceLineNumber: lineNumber,
			displayLineNumber: lineNumber + parameters.lineNumbers.offset,
			defaultHighlight: matches.default,
			alternativeHighlights: matches.alternatives,
		});
	}
	return rows;
}
