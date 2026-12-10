import { describe, expect, it, vi } from "vitest";
import { EditorState, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createCodeblockCodeMirrorExtensions } from "../src/EditingView";
import { DEFAULT_SETTINGS } from "../src/Settings";
import { editorEditorField, editorInfoField, editorLivePreviewField } from "obsidian";

vi.mock("obsidian", async importOriginal => ({
	...await importOriginal(),
	editorInfoField: StateField.define({create: () => ({file:{path:"note.md"}}), update: value => value}),
	editorEditorField: StateField.define({create: () => ({defaultCharacterWidth:8}), update: value => value}),
	editorLivePreviewField: StateField.define({create: () => true, update: value => value}),
}));
vi.mock("../src/ReadingView", () => ({readingDocumentFold:vi.fn()}));
vi.mock("@codemirror/language", () => ({
	syntaxTree: state => ({
		iterate({enter}) { enter({from:0,type:{name:"HyperMD-codeblock-begin"}}); },
		cursorAt() {
			const closing=[...state.doc.toString().matchAll(/^```+$/gm)].at(-1);
			let visited=false;
			return {from:0,name:"HyperMD-codeblock-begin",next() {
				if (visited||!closing) return false;
				visited=true;this.from=closing.index;this.name="HyperMD-codeblock-end";return true;
			}};
		},
	}),
}));

function fenceState(option, {language="javascript", globalUnwrap=true, livePreview=true, editing=false, closed=true, body="long line\nshort", closing="```"} = {}) {
	const settings = structuredClone(DEFAULT_SETTINGS);
	settings.currentTheme.settings.codeblock.unwrapLines = globalUnwrap;
	const plugin = {settings,languageIcons:{},app:{metadataCache:{getCache:() => null}}};
	const doc = "```" + language + " " + option + "\n" + body + (closed?"\n"+closing:"") + "\n\noutside";
	let state = EditorState.create({
		doc,selection:{anchor:editing?doc.indexOf("long line"):doc.length},
		extensions:[editorInfoField,editorEditorField,editorLivePreviewField.init(() => livePreview),createCodeblockCodeMirrorExtensions(settings,plugin)],
	});
	state.facet(EditorView.updateListener)[0]({startState:state,state,view:{dispatch(spec) { state = state.update(spec).state; }}});
	const rows=[],headers=[],replacements=[];
	for (const decorations of state.facet(EditorView.decorations)) {
		if (typeof decorations === "function") continue;
		for (let iter=decorations.iter();iter.value;iter.next()) {
			if (iter.value.spec.attributes) rows.push(iter.value.spec.attributes);
			if (iter.value.spec.block && iter.from === iter.to) headers.push(iter.value.spec.widget.codeblockParameters);
			if (iter.from < iter.to) replacements.push({from:iter.from,to:iter.to});
		}
	}
	return {rows,headers,replacements};
}

describe("native fence editing", () => {
	it.each(["", "unwrap", "unwrap:true", "unwrap:inactive", "wrap", "unwrap:false"])("keeps %s directly editable with the selection inside or outside", option => {
		for (const editing of [false,true]) {
			const {rows,headers,replacements}=fenceState(option+" ln:true hl:1",{editing});
			expect(replacements).toEqual([]);
			expect(headers).toHaveLength(1);
			expect(rows).toHaveLength(4);
			expect(rows[1].class).toContain("code-styler-line-highlighted");
			for (const row of rows) {
				expect(row.style).not.toMatch(/wrapping|white-space|overflow/);
				expect(row.class).not.toContain("code-styler-wrapping");
			}
		}
	});
	it.each([true,false])("keeps native fence decorations independent of global unwrap=%s", globalUnwrap => {
		expect(fenceState("",{globalUnwrap})).toEqual(fenceState("",{globalUnwrap:!globalUnwrap}));
	});
	it("preserves parsed wrapping parameters for rendered views", () => {
		expect(fenceState("wrap").headers[0].lineUnwrap.alwaysDisabled).toBe(true);
		expect(fenceState("unwrap").headers[0].lineUnwrap.alwaysEnabled).toBe(true);
	});
	it("supports fences without a language, including the reported ASCII table", () => {
		expect(fenceState("unwrap",{language:""}).headers[0].language).toBe("");
	});
	it.each(["```", "````"])("decorates fence-looking source lines until the syntax tree's closing %s", closing => {
		const body="long line\n```python\nstill code";
		expect(fenceState("",{body,closing}).rows).toHaveLength(5);
	});
	it("leaves source mode and ignored fences undecorated", () => {
		expect(fenceState("unwrap",{livePreview:false})).toEqual({rows:[],headers:[],replacements:[]});
		expect(fenceState("unwrap ignore")).toEqual({rows:[],headers:[],replacements:[]});
	});
	it("keeps unclosed fences directly editable", () => {
		const {rows,replacements}=fenceState("unwrap",{closed:false});
		expect(rows.length).toBeGreaterThan(0);
		expect(replacements).toEqual([]);
	});
});
