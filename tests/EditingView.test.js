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
	syntaxTree: state => ({iterate({enter}) {
		enter({from:0,type:{name:"HyperMD-codeblock-begin"}});
	}}),
}));

function lineDecorations(option, globalUnwrap = true, livePreview = true) {
	const settings = structuredClone(DEFAULT_SETTINGS);
	settings.currentTheme.settings.codeblock.unwrapLines = globalUnwrap;
	const plugin = {settings,languageIcons:{},app:{metadataCache:{getCache:() => null}}};
	let state = EditorState.create({
		doc: "```javascript " + option + "\nlong line\nshort\n```",
		extensions: [editorInfoField,editorEditorField,editorLivePreviewField.init(() => livePreview),createCodeblockCodeMirrorExtensions(settings,plugin)],
	});
	// Activate the same Live Preview compartment as the first editor update.
	state.facet(EditorView.updateListener)[0]({startState:state,state,view:{dispatch(spec) { state = state.update(spec).state; }}});
	const rows = [];
	for (const decorations of state.facet(EditorView.decorations)) {
		if (typeof decorations === "function") continue;
		for (let iter = decorations.iter(); iter.value; iter.next()) {
			if (iter.value.spec.attributes) rows.push({from:iter.from,...iter.value.spec.attributes});
		}
	}
	return rows;
}

describe("editable fence wrapping", () => {
	it.each([
		["unwrap", "pre"], ["unwrap:true", "pre"], ["unwrap:inactive", "pre"],
		["wrap", "pre-wrap"], ["unwrap:false", "pre-wrap"],
	])("applies %s to the opening fence, code and closing fence", (option, wrapping) => {
		const rows = lineDecorations(option + " ln:true hl:1");
		expect(rows).toHaveLength(4);
		for (const row of rows) {
			expect(row.class).toContain("code-styler-wrapping");
			expect(row.style).toContain(`--code-styler-line-wrapping: ${wrapping};`);
		}
		expect(rows[1].class).toContain("code-styler-line-highlighted");
	});
	it.each([true,false])("keeps unspecified fences independent of global unwrap=%s", globalUnwrap => {
		for (const row of lineDecorations("ln:false",globalUnwrap)) {
			expect(row.class).not.toContain("code-styler-wrapping");
			expect(row.style).not.toContain("--code-styler-line-wrapping");
		}
	});
	it("keeps source mode and ignored fences undecorated", () => {
		expect(lineDecorations("unwrap:true",true,false)).toEqual([]);
		expect(lineDecorations("unwrap:true ignore")).toEqual([]);
	});
});
