import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownRenderer } from "obsidian";
import { parseReferenceParameters } from "../src/Parsing/ReferenceParsing";
import { getReference, referenceCodeblockProcessor } from "../src/Referencing";
import { parseCodeblockSource } from "../src/Parsing/CodeblockParsing";
import { getLineClass } from "../src/CodeblockDecorating";
import { DEFAULT_SETTINGS } from "../src/Settings";
import { renderSpecificReadingSection } from "../src/ReadingView";

vi.mock("../src/ReadingView", () => ({ renderSpecificReadingSection: vi.fn() }));
vi.mock("../src/EditingView", () => ({ rerender: vi.fn() }));

const source = Array.from({length: 30}, (_, index) => `line ${index + 1}`).join("\n");
function makePlugin(content = source) {
	return {
		app: {
			plugins: {plugins: {}},
			vault: {adapter: {
				exists: async () => true,
				read: async () => content,
				getFilePath: path => path,
			}},
		},
		settings: structuredClone(DEFAULT_SETTINGS),
		registerDomEvent: vi.fn(),
	};
}
function referenceBlock(parameters, header = "```reference hl:2,7,23 fold") {
	return [header, 'file: "@/code/example.py"', ...parameters, ""];
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("reference line ranges", () => {
	it.each([
		['"1-3,5-10,20-29"', [[1,3],[5,10],[20,29]]],
		['" 2, 5 - 8 "', [[2,2],[5,8]]],
		["7", [[7,7]]],
	])("parses lines: %s", (value, ranges) => {
		expect(parseReferenceParameters(`file: "@/example.py"\nlines: ${value}`).lines).toEqual(ranges);
	});

	it.each(['""', '"0"', '"5-2"', '"1-3,abc"'])("rejects malformed lines: %s", value => {
		expect(() => parseReferenceParameters(`file: "@/example.py"\nlines: ${value}`)).toThrow("Invalid line range");
	});

	it("keeps the full source for highlighting and prepares only the selected copy text", async () => {
		const reference = await getReference(referenceBlock(['lines: "1-3,5-10,20-29"']), "note.md", makePlugin());
		expect(reference.lines).toEqual([[1,3],[5,10],[20,29]]);
		expect(reference.code).toContain(`\n${source}\n`);
		expect(reference.copyText).toBe([source.split("\n").slice(0,3).join("\n"), source.split("\n").slice(4,10).join("\n"), source.split("\n").slice(19,29).join("\n")].join("\n...\n"));
	});

	it("preserves blank first lines and indentation, including CRLF input", async () => {
		const reference = await getReference(referenceBlock(['lines: "1-2,4"']), "note.md", makePlugin("\r\n    indented\r\nhidden\r\nlast\r\n"));
		expect(reference.copyText).toBe("\n    indented\n...\nlast");
		expect(reference.code).toContain("\n\n    indented\nhidden\nlast\n");
	});

	it("preserves the existing start/end path", async () => {
		const reference = await getReference(referenceBlock(["start: 13", "end: 15"]), "note.md", makePlugin());
		expect(reference.startLine).toBe(13);
		expect(reference.code).toContain("\nline 13\nline 14\nline 15\n");
		expect(reference.lines).toBeUndefined();
	});

	it("uses lines ahead of start/end and preserves source-number highlights and folding", async () => {
		const block = referenceBlock(['lines: "1-3,5-10,20-29"', "start: 13", "end: 15"]);
		const {codeblocksParameters: [parameters]} = await parseCodeblockSource([...block.slice(0,-1), "```"], makePlugin(), "note.md");
		expect(parameters.referenceLines).toEqual([[1,3],[5,10],[20,29]]);
		expect(parameters.lineNumbers).toMatchObject({offset: 0, alwaysEnabled: true});
		expect(parameters.fold.enabled).toBe(true);
		expect(getLineClass(parameters, 23, "line 23")).toContain("code-styler-line-highlighted");
		expect(getLineClass(parameters, 24, "line 24")).toEqual(["code-styler-line"]);
	});

	it("respects explicitly hidden line numbers", async () => {
		const block = referenceBlock(['lines: "13-15"'], "```reference ln:false hl:14");
		const {codeblocksParameters: [parameters]} = await parseCodeblockSource([...block.slice(0,-1), "```"], makePlugin(), "note.md");
		expect(parameters.lineNumbers).toEqual({offset: 0, alwaysEnabled: false, alwaysDisabled: true});
		expect(getLineClass(parameters, 14, "line 14")).toContain("code-styler-line-highlighted");
	});

	it("replaces the native copy handler with selected text, including ellipses", async () => {
		const plugin = makePlugin();
		const button = {};
		const nativeButton = {cloneNode: () => button, replaceWith: vi.fn()};
		const element = {querySelectorAll: () => [], querySelector: () => nativeButton};
		const block = referenceBlock(['lines: "1-3,20-21"']);
		const context = {sourcePath: "note.md", getSectionInfo: () => ({text: [...block.slice(0,-1), "```"].join("\n"), lineStart: 0, lineEnd: block.length - 1})};
		const render = vi.spyOn(MarkdownRenderer, "render");
		const writeText = vi.fn();
		vi.stubGlobal("navigator", {clipboard: {writeText}});
		await referenceCodeblockProcessor(block.slice(1,-1).join("\n"), element, context, plugin);
		expect(render).toHaveBeenCalled();
		expect(renderSpecificReadingSection).toHaveBeenCalled();
		expect(nativeButton.replaceWith).toHaveBeenCalledWith(button);
		const [target, event, copy] = plugin.registerDomEvent.mock.calls[0];
		expect([target, event]).toEqual([button, "click"]);
		copy();
		expect(writeText).toHaveBeenCalledWith("line 1\nline 2\nline 3\n...\nline 20\nline 21");
	});
});
