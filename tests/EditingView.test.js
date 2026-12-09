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
	const rows=[],previews=[];
	for (const decorations of state.facet(EditorView.decorations)) {
		if (typeof decorations === "function") continue;
		for (let iter=decorations.iter();iter.value;iter.next()) {
			if (iter.value.spec.attributes) rows.push(iter.value.spec.attributes);
			if (iter.value.spec.widget?.source) previews.push({from:iter.from,to:iter.to,widget:iter.value.spec.widget});
		}
	}
	return {rows,previews};
}

describe("fence previews and editing", () => {
	it.each(["", "unwrap", "unwrap:true", "unwrap:inactive", "wrap", "unwrap:false"])("previews %s outside the selection and leaves editing free of unwrap styles", option => {
		const preview=fenceState(option+" ln:true hl:1");
		expect(preview.rows).toEqual([]);
		expect(preview.previews).toHaveLength(1);
		expect(preview.previews[0].widget.source).toContain("long line\nshort\n```");
		const editing=fenceState(option+" ln:true hl:1",{editing:true});
		expect(editing.previews).toEqual([]);
		expect(editing.rows).toHaveLength(4);
		expect(editing.rows[1].class).toContain("code-styler-line-highlighted");
		for (const row of editing.rows) expect(row.style).not.toContain("--code-styler-line-wrapping");
	});
	it.each([true,false])("does not force a per-block override when global unwrap=%s", globalUnwrap => {
		const {previews}=fenceState("",{globalUnwrap});
		expect(previews[0].widget.codeblockParameters.lineUnwrap).toEqual({alwaysEnabled:false,alwaysDisabled:false,activeWrap:false});
	});
	it.each([true,false])("keeps explicit overrides when global unwrap=%s", globalUnwrap => {
		expect(fenceState("wrap",{globalUnwrap}).previews[0].widget.codeblockParameters.lineUnwrap.alwaysDisabled).toBe(true);
		expect(fenceState("unwrap",{globalUnwrap}).previews[0].widget.codeblockParameters.lineUnwrap.alwaysEnabled).toBe(true);
	});
	it("supports fences without a language, including the reported ASCII table", () => {
		expect(fenceState("unwrap",{language:""}).previews[0].widget.codeblockParameters.language).toBe("");
	});
	it.each(["```", "````"])("keeps fence-looking source lines inside the preview until the closing %s", closing => {
		const body="long line\n```python\nstill code";
		expect(fenceState("",{body,closing}).previews[0].widget.source).toContain(body+"\n"+closing);
	});
	it("leaves source mode, ignored fences and unclosed fences without a preview", () => {
		expect(fenceState("unwrap",{livePreview:false})).toEqual({rows:[],previews:[]});
		expect(fenceState("unwrap ignore")).toEqual({rows:[],previews:[]});
		expect(fenceState("unwrap",{closed:false}).previews).toEqual([]);
	});
});
