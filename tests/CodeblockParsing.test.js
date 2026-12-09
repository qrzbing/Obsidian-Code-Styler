import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownRenderer } from "obsidian";
import { parseReferenceParameters } from "../src/Parsing/ReferenceParsing";
import { getReference, referenceCodeblockProcessor } from "../src/Referencing";
import { adjustReference, parseCodeblockParameters, parseCodeblockSource } from "../src/Parsing/CodeblockParsing";
import { createHeader, getLineClass } from "../src/CodeblockDecorating";
import { DEFAULT_SETTINGS } from "../src/Settings";
import { remakeCodeblocks } from "../src/ReadingView";

vi.mock("../src/ReadingView", () => ({ remakeCodeblocks: vi.fn() }));
vi.mock("../src/EditingView", () => ({ rerender: vi.fn() }));

const source = Array.from({length: 30}, (_, index) => `line ${index + 1}`).join("\n");
function makePlugin(content = source) {
	return {
		app: {
			plugins: {plugins: {}},
			vault: {adapter: {
				exists: async () => true,
				read: async () => content,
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

describe("line-number defaults", () => {
	it("leaves ordinary codeblocks unnumbered in the default theme", () => {
		expect(DEFAULT_SETTINGS.currentTheme.settings.codeblock.lineNumbers).toBe(false);
		expect(parseCodeblockParameters("```python",DEFAULT_SETTINGS.currentTheme).lineNumbers).toEqual({offset:0,alwaysEnabled:false,alwaysDisabled:false});
		expect(parseCodeblockParameters("```python ln:true",DEFAULT_SETTINGS.currentTheme).lineNumbers.alwaysEnabled).toBe(true);
	});
	it.each([
		[[], "", true],
		[['lines: "2-3"'], "", true],
		[[], " ln:false", false],
		[['lines: "2-3"'], " ln:false", false],
	])("numbers reference blocks unless explicitly disabled: %j%s", async (lines, option, enabled) => {
		const block = referenceBlock(lines,"```reference" + option);
		const {codeblocksParameters:[parameters]} = await parseCodeblockSource([...block.slice(0,-1),"```"],makePlugin(),"note.md");
		expect(parameters.lineNumbers).toEqual({offset:0,alwaysEnabled:enabled,alwaysDisabled:!enabled});
	});
});

describe("reference title links", () => {
	it.each(["@/code/example.py", "./code/example.py", "code/example.py"])("links to the source already read for %s", async filePath => {
		const plugin = makePlugin();
		const read = vi.spyOn(plugin.app.vault.adapter,"read");
		const block = ["```reference", `file: ${JSON.stringify(filePath)}`, ""];
		const reference = await getReference(block,"notes/note.md",plugin);
		const parameters = adjustReference(parseCodeblockParameters(block[0],plugin.settings.currentTheme),reference);
		expect(reference.path).toBe("code/example.py");
		expect(read).toHaveBeenCalledTimes(1);
		expect(read).toHaveBeenCalledWith(reference.path);
		expect(parameters.title).toBe("example.py");
		expect(parameters.reference).toBe(reference.path);
	});

	it("reuses the file resolved from a wikilink", async () => {
		const plugin = makePlugin();
		plugin.app.metadataCache = {getFirstLinkpathDest: vi.fn(() => ({path: "code/example.py"}))};
		const read = vi.spyOn(plugin.app.vault.adapter,"read");
		const reference = await getReference(["```reference", 'file: "[[example.py]]"', ""],"note.md",plugin);
		const parameters = adjustReference(parseCodeblockParameters("```reference",plugin.settings.currentTheme),reference);
		expect(read).toHaveBeenCalledTimes(1);
		expect(read).toHaveBeenCalledWith("code/example.py");
		expect(parameters).toMatchObject({title: "example.py", reference: "code/example.py"});
	});

	it.each([
		["title:Custom", "Custom", "code/example.py"],
		["ref:[[other.md|Other]]", "Other", "other.md"],
		["title:[[other.md|Custom]]", "Custom", "other.md"],
		["ref:https://example.com/source", "URL", "https://example.com/source"],
		["ref:[External](file:///custom.py)", "External", "file:///custom.py"],
	])("preserves the explicit title or destination: %s", async (header, title, destination) => {
		const {codeblocksParameters: [parameters]} = await parseCodeblockSource([...referenceBlock([],"```reference " + header).slice(0,-1),"```"],makePlugin(),"note.md");
		expect(parameters).toMatchObject({title, reference: destination});
	});

	it("keeps remote links pointed at the original website", () => {
		const parameters = parseCodeblockParameters("```reference",DEFAULT_SETTINGS.currentTheme);
		const reference = {path: "https://example.com/raw/example.py", language: "py", code: "", external: {info: {title: "example.py", url: "https://example.com/raw/example.py", displayUrl: "https://example.com/blob/example.py"}}};
		expect(adjustReference(parameters,reference)).toMatchObject({title: "example.py", reference: "https://example.com/blob/example.py", externalReference: reference});
	});

	it("renders only the filename as the label of the internal link", async () => {
		const plugin = makePlugin();
		plugin.languageIcons = {};
		vi.stubGlobal("createDiv", () => ({classList: {add: vi.fn()}, appendChild: vi.fn()}));
		const render = vi.spyOn(MarkdownRenderer,"render");
		const reference = await getReference(referenceBlock([]),"note.md",plugin);
		const parameters = adjustReference(parseCodeblockParameters("```reference",plugin.settings.currentTheme),reference);
		createHeader(parameters,plugin.settings.currentTheme.settings,"note.md",plugin);
		expect(render).toHaveBeenCalledTimes(1);
		expect(render).toHaveBeenCalledWith(plugin.app,"[[code/example.py|example.py]]",expect.objectContaining({title: "example.py"}),"note.md",plugin);
	});
});

describe("reference line ranges", () => {
	it.each([
		['"1-3,5-10,20-29"', [[1,3],"...",[5,10],"...",[20,29]]],
		['" 2, 5 - 8 "', [[2,2],"...",[5,8]]],
		["7", [[7,7]]],
		['",123-126"', ["...",[123,126]]],
		['"123-126,"', [[123,126],"..."]],
		['",123-126,"', ["...",[123,126],"..."]],
		['"123-126,,140-142"', [[123,126],"...","...",[140,142]]],
		['",,123-126,,"', ["...","...",[123,126],"...","..."]],
		['","', ["..."]],
		['",,"', ["...","..."]],
		['" ,1-6 , , 10-20,50"', ["...",[1,6],"...","...",[10,20],"...",[50,50]]],
		['"1 0 - 1 2"', [[10,12]]],
	])("parses lines: %s", (value, ranges) => {
		expect(parseReferenceParameters(`file: "@/example.py"\nlines: ${value}`).lines).toEqual(ranges);
	});

	it.each(['""', '" "', '"   "', '"0"', '"5-2"', '"1-3,abc"', '",abc,"', '"..."', '"9007199254740992"'])("rejects malformed lines: %s", value => {
		expect(() => parseReferenceParameters(`file: "@/example.py"\nlines: ${value}`)).toThrow("Invalid line range");
	});

	it("keeps the full source for highlighting and prepares only the selected copy text", async () => {
		const reference = await getReference(referenceBlock(['lines: "1-3,5-10,20-29"']), "note.md", makePlugin());
		expect(reference.lines).toEqual([[1,3],"...",[5,10],"...",[20,29]]);
		expect(reference.code).toContain(`\n${source}\n`);
		expect(reference.copyText).toBe([source.split("\n").slice(0,3).join("\n"), source.split("\n").slice(4,10).join("\n"), source.split("\n").slice(19,29).join("\n")].join("\n...\n"));
	});

	it("preserves blank first lines and indentation, including CRLF input", async () => {
		const reference = await getReference(referenceBlock(['lines: "1-2,4"']), "note.md", makePlugin("\r\n    indented\r\nhidden\r\nlast\r\n"));
		expect(reference.copyText).toBe("\n    indented\n...\nlast");
		expect(reference.code).toContain("\n\n    indented\nhidden\nlast\n");
	});

	it.each([
		[",1-2", "...\nfirst\n"],
		["1-2,", "first\n\n..."],
		[",2,", "...\n\n..."],
		[",1-2,,4,", "...\nfirst\n\n...\n...\nfourth\n..."],
		[",,", "...\n..."],
		["4,2-3,2", "fourth\n...\n\nthird\n...\n"],
		["2-3,9-10", "\nthird\n...\n"],
	])("copies each comma as one ellipsis without trimming source whitespace: %s", async (lines, expected) => {
		const reference = await getReference(referenceBlock([`lines: "${lines}"`]), "note.md", makePlugin("first\n\nthird\nfourth"));
		expect(reference.copyText).toBe(expected);
	});

	it("preserves the full source and whitespace when lines is omitted", async () => {
		const reference = await getReference(referenceBlock([]), "note.md", makePlugin("\r\n    indented\r\nlast  \r\n\r\n"));
		expect(reference.code).toContain("\n\n    indented\nlast  \n\n\n```");
		expect(reference.lines).toBeUndefined();
	});

	it.each(["start: 13", "end: 15", "start: 13\nend: 15"])("ignores unsupported reference parameters: %s", async parameters => {
		expect(parseReferenceParameters(`file: "@/example.py"\n${parameters}`)).toEqual({filePath: "@/example.py", language: "py"});
		const reference = await getReference(referenceBlock([parameters]), "note.md", makePlugin());
		expect(reference.code).toContain(`\n${source}\n`);
		expect(reference.lines).toBeUndefined();
	});

	it("preserves source-number highlights and folding with lines and unsupported parameters", async () => {
		const block = referenceBlock(['lines: ",1-3,,5-10,20-29,"', "start: 13", "end: 15"]);
		const {codeblocksParameters: [parameters]} = await parseCodeblockSource([...block.slice(0,-1), "```"], makePlugin(), "note.md");
		expect(parameters.referenceLines).toEqual(["...",[1,3],"...","...",[5,10],"...",[20,29],"..."]);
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
		const read = vi.spyOn(plugin.app.vault.adapter,"read");
		const button = {};
		const nativeButton = {cloneNode: () => button, replaceWith: vi.fn()};
		const pre = {};
		const node = {};
		const staging = {querySelectorAll: () => [pre], querySelector: () => nativeButton, childNodes: [node], classList: {contains: () => true}};
		const element = {replaceChildren: vi.fn(), classList: {toggle: vi.fn()}};
		vi.stubGlobal("createDiv", () => staging);
		const block = referenceBlock(['lines: ",1-3,,20-21,"']);
		const context = {sourcePath: "note.md", getSectionInfo: () => ({text: [...block.slice(0,-1), "```"].join("\n"), lineStart: 0, lineEnd: block.length - 1})};
		const render = vi.spyOn(MarkdownRenderer, "render").mockImplementation(async (_app, _code, target) => {
			expect(target).toBe(staging);
			expect(element.replaceChildren).not.toHaveBeenCalled();
		});
		remakeCodeblocks.mockImplementationOnce(async () => {
			expect(element.replaceChildren).not.toHaveBeenCalled();
		});
		const writeText = vi.fn();
		vi.stubGlobal("navigator", {clipboard: {writeText}});
		await referenceCodeblockProcessor(block.slice(1,-1).join("\n"), element, context, plugin);
		expect(render).toHaveBeenCalled();
		expect(remakeCodeblocks).toHaveBeenCalledWith([pre], [expect.objectContaining({referenceLines: ["...",[1,3],"...","...",[20,21],"..."]})], "note.md", true, false, plugin, expect.objectContaining({owner:plugin,isCurrent:expect.any(Function)}));
		expect(read).toHaveBeenCalledTimes(1);
		expect(nativeButton.replaceWith).toHaveBeenCalledWith(button);
		expect(element.classList.toggle).toHaveBeenCalledWith("code-styler-pre-parent",true);
		expect(element.replaceChildren).toHaveBeenCalledTimes(1);
		expect(element.replaceChildren).toHaveBeenCalledWith(node);
		const [target, event, copy] = plugin.registerDomEvent.mock.calls[0];
		expect([target, event]).toEqual([button, "click"]);
		copy();
		expect(writeText).toHaveBeenCalledWith("...\nline 1\nline 2\nline 3\n...\n...\nline 20\nline 21\n...");
	});

	it("does not publish an older render after a newer render completes", async () => {
		const nodes = [{}, {}];
		const containers = nodes.map(node => ({querySelectorAll: () => [], querySelector: () => null, childNodes: [node], classList: {contains: () => false}}));
		vi.stubGlobal("createDiv", vi.fn().mockReturnValueOnce(containers[0]).mockReturnValueOnce(containers[1]));
		const element = {replaceChildren: vi.fn(), classList: {toggle: vi.fn()}};
		const block = referenceBlock(['lines: "1-3"']);
		const context = {sourcePath: "note.md", getSectionInfo: () => ({text: [...block.slice(0,-1), "```"].join("\n"), lineStart: 0, lineEnd: block.length - 1})};
		let finishFirst;
		const render = vi.spyOn(MarkdownRenderer,"render").mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
		const first = referenceCodeblockProcessor(block.slice(1,-1).join("\n"),element,context,makePlugin());
		await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
		await referenceCodeblockProcessor(block.slice(1,-1).join("\n"),element,context,makePlugin());
		finishFirst();
		await first;
		expect(element.replaceChildren).toHaveBeenCalledTimes(1);
		expect(element.replaceChildren).toHaveBeenCalledWith(nodes[1]);
	});
});
