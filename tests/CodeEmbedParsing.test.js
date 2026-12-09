import { afterEach, describe, expect, it, vi } from "vitest";
import { codeEmbedLanguage, codeEmbedTarget, parseCodeEmbedOptions } from "../src/Parsing/CodeEmbedParsing";
import { adjustReference } from "../src/Parsing/CodeblockParsing";
import { DEFAULT_SETTINGS } from "../src/Settings";

vi.mock("../src/ReadingView", () => ({remakeCodeblocks:vi.fn()}));
vi.mock("../src/EditingView", () => ({rerender:vi.fn()}));
const theme = DEFAULT_SETTINGS.currentTheme;
afterEach(() => vi.unstubAllGlobals());

describe("code embed syntax", () => {
	it.each(["", "Configuration reader", "@2-3"])("keeps default line numbers off after rendering options: %s", alias => {
		const {parameters,lines} = parseCodeEmbedOptions(alias,"python",theme);
		expect(adjustReference(parameters,{path:"src/main.py",language:"python",code:"",lines}).lineNumbers).toEqual({offset:0,alwaysEnabled:false,alwaysDisabled:false});
	});
	it.each([true,false])("respects explicit ln:%s on selected embeds", enabled => {
		const {parameters,lines} = parseCodeEmbedOptions(`@2-3 ln:${enabled}`,"python",theme);
		expect(adjustReference(parameters,{path:"src/main.py",language:"python",code:"",lines}).lineNumbers).toEqual({offset:0,alwaysEnabled:enabled,alwaysDisabled:!enabled});
	});
	it("keeps the native path and extra pipes in options", () => {
		expect(codeEmbedTarget('src/main@v2.py|@1-3 #2 hl:/a|b/')).toEqual({path:"src/main@v2.py",alias:"@1-3 #2 hl:/a|b/"});
	});
	it.each(["https://example.com/file.py|@1-3","file:///x.py","note.md#Heading","//example.com/file.py","|@1-3"])("leaves native subpaths and non-vault targets alone: %s", value => {
		expect(codeEmbedTarget(value)).toBeUndefined();
	});
	it.each(["配置读取","Example code","folder","unwrapped title"])("preserves the ordinary alias %s", alias => {
		expect(parseCodeEmbedOptions(alias,"python",theme).parameters.title).toBe(alias);
	});
	it("combines selection, original-number highlights, and styling", () => {
		const {parameters,lines} = parseCodeEmbedOptions('@,1-6,,10-20, #2,12 title:"配置读取" unwrap:true ln:false fold',"python",theme);
		expect(lines).toEqual(["...",[1,6],"...","...",[10,20],"..."]);
		expect(parameters.highlights.default.lineNumbers).toEqual([2,12]);
		expect(parameters).toMatchObject({title:"配置读取",fold:{enabled:true},lineUnwrap:{alwaysEnabled:true},lineNumbers:{alwaysDisabled:true}});
	});
	it("ignores whitespace inside quoted selectors", () => {
		const parsed = parseCodeEmbedOptions('@" ,1-6 , , 10-20,50 " #"2, 12" unwrap:inactive',"python",theme);
		expect(parsed.lines).toEqual(["...",[1,6],"...","...",[10,20],"...",[50,50]]);
		expect(parsed.parameters.highlights.default.lineNumbers).toEqual([2,12]);
		expect(parsed.parameters.lineUnwrap.activeWrap).toBe(true);
	});
	it.each(["@",'@" "',"@0","@5-2","@bad","#bad"])("rejects invalid explicit selectors: %s", value => {
		expect(() => parseCodeEmbedOptions(value,"python",theme)).toThrow("Invalid line range");
	});
	it("retains linked titles, explicit targets, and regex alternatives", () => {
		const parsed = parseCodeEmbedOptions('title:[A](notes/a.md) ref:[B](notes/b.md#Heading) hl:/foo|bar/ fold',"python",theme);
		expect(parsed.parameters).toMatchObject({title:"A",reference:"notes/b.md#Heading",fold:{enabled:true}});
		expect(parsed.parameters.highlights.default.regularExpressions[0].test("bar")).toBe(true);
	});
	it("keeps nested parentheses and spaces in separate link parameters", () => {
		const parsed = parseCodeEmbedOptions('title:[A label](notes/a (b(c)).md) ref:[B label](notes/b (c).md) fold',"python",theme);
		expect(parsed.parameters).toMatchObject({title:"A label",reference:"notes/b (c).md",fold:{enabled:true}});
	});

	it("shows literal parameter words through title:", () => {
		expect(parseCodeEmbedOptions('title:"fold"',"python",theme).parameters.title).toBe("fold");
	});
	it("uses existing mode metadata without taking over native attachments", () => {
		vi.stubGlobal("window",{CodeMirror:{modeInfo:[{name:"Python",mode:"python",ext:["py"]},{name:"XML",mode:"xml",ext:["xml","svg"]}]}});
		expect(codeEmbedLanguage("src/main.py")).toBeDefined();
		expect(codeEmbedLanguage("output.txt")).toBe("text");
		for (const path of ["note.md","drawing.svg","photo.png","paper.pdf","data.canvas","view.base","archive.zip"]) expect(codeEmbedLanguage(path)).toBeUndefined();
	});
});
