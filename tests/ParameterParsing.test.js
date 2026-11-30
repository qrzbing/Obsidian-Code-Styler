import { describe, expect, it, vi } from "vitest";
import { parseCodeblockParameters } from "../src/Parsing/CodeblockParsing";
import { parseInlineCode } from "../src/Parsing/InlineCodeParsing";
import { DEFAULT_SETTINGS } from "../src/Settings";

vi.mock("../src/ReadingView", () => ({renderSpecificReadingSection: vi.fn()}));

describe("quoted code parameters", () => {
	it.each([
		["example.py", "example.py"],
		['"long filename.py"', "long filename.py"],
		["'long filename.py'", "long filename.py"],
		['"file with \'inner\' quotes.py"', "file with 'inner' quotes.py"],
		['""', ""],
	])("parses %s consistently in codeblock titles, fold labels and inline titles", (value, expected) => {
		for (const separator of [":", "="]) {
			const block = parseCodeblockParameters("```python title" + separator + value, DEFAULT_SETTINGS.currentTheme);
			expect(block.title).toBe(expected);
			const folded = parseCodeblockParameters("```python fold" + separator + value, DEFAULT_SETTINGS.currentTheme);
			expect(folded.fold).toEqual({enabled: true, placeholder: expected});
			const inline = parseInlineCode(`{python title${separator}${value}} print(1)`);
			expect(inline.parameters.title).toBe(expected);
			expect(inline.text).toBe("print(1)");
		}
	});
});
