import { afterEach, expect, it, vi } from "vitest";
import { Component, MarkdownRenderer } from "obsidian";
import { renderCodeblock, renderReference } from "../src/ReferenceRendering";
import { prepareReferenceContent } from "../src/Referencing";
import { createCodeblockParameters } from "../src/Parsing/CodeblockParsing";
import { remakeCodeblocks } from "../src/ReadingView";

vi.mock("../src/ReadingView", () => ({remakeCodeblocks:vi.fn()}));
vi.mock("../src/EditingView", () => ({rerender:vi.fn()}));
afterEach(() => {vi.restoreAllMocks();vi.unstubAllGlobals();vi.clearAllMocks();});

function elements() {
	const stages=[];
	vi.stubGlobal("createDiv",()=>{
		const stage={querySelectorAll:()=>[],querySelector:()=>null,childNodes:[{}],classList:{contains:()=>false}};
		stages.push(stage);return stage;
	});
	return {stages,target:{replaceChildren:vi.fn(),classList:{toggle:vi.fn()}}};
}
const source=()=>({path:"source.py",language:"py",code:"```py\nvalue\n```"});

it("uses the render owner and discards output when that owner becomes inactive", async()=>{
	const {target}=elements(),owner=new Component(),plugin={app:{}};
	let active=true,finish;
	const render=vi.spyOn(MarkdownRenderer,"render").mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
	const pending=renderReference(async()=>source(),target,createCodeblockParameters(),"note.md",plugin,owner,()=>active);
	await vi.waitFor(() => expect(render).toHaveBeenCalled());expect(render.mock.calls[0][4]).toBe(owner);
	active=false;finish();await pending;
	expect(target.replaceChildren).not.toHaveBeenCalled();expect(remakeCodeblocks).not.toHaveBeenCalled();
});

it("renders ordinary fences without adding a reference title or destination", async () => {
	const {target}=elements(),parameters=createCodeblockParameters();
	parameters.language="python";
	await renderCodeblock(async()=>({code:"```python\nvalue\n```"}),target,parameters,"note.md",{app:{}});
	expect(remakeCodeblocks).toHaveBeenCalledWith([],[parameters],"note.md",true,false,expect.anything(),expect.anything());
	expect(parameters).toMatchObject({title:"",reference:"",language:"python"});
});

it("publishes only the newest load for a shared target", async()=>{
	const {target,stages}=elements(),plugin={app:{}};
	let finish;
	const old=renderReference(()=>new Promise(resolve=>{finish=resolve;}),target,createCodeblockParameters(),"note.md",plugin);
	await renderReference(async()=>source(),target,createCodeblockParameters(),"note.md",plugin);
	finish(source());await old;
	expect(target.replaceChildren).toHaveBeenCalledTimes(1);
	expect(target.replaceChildren).toHaveBeenCalledWith(...stages[1].childNodes);
});

it.each(["first\n````\nlast","first\n  ````\nlast"])("protects full-source rendering from backtick fences: %s",content=>{
	const reference=prepareReferenceContent(content,{path:"source.py",language:"py",code:""});
	expect(reference.code).toBe("`````py \n"+content+"\n`````");
});
