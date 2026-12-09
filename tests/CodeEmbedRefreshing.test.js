import { afterEach, describe, expect, it, vi } from "vitest";
import { Component, TFile } from "obsidian";
import { CodeEmbedRefreshing } from "../src/CodeEmbedRefreshing";

function fixture() {
	vi.useFakeTimers();
	vi.stubGlobal("window",globalThis);
	const listeners = new Map();
	const read = vi.fn(async file => file.path);
	const vault = {read,on:(event,callback) => {listeners.set(event,callback);return {off:()=>listeners.delete(event)};}};
	const index = new CodeEmbedRefreshing({app:{vault,workspace:{on:()=>({off:()=>{}})}}});
	return {index,read,listeners,fire:(event,...args)=>listeners.get(event)?.(...args)};
}
afterEach(() => {vi.useRealTimers();vi.unstubAllGlobals();});

describe("local embed refresh", () => {
	it("shares one source read per batch, coalesces saves, and ignores unrelated files", async () => {
		const f=fixture(), file=new TFile("main.py"), owners=[new Component(),new Component()];
		const render=vi.fn(async (_file,read) => {if(read)await read();});
		await Promise.all(owners.map(owner=>f.index.watch(()=>file,render,owner)));
		f.read.mockClear();render.mockClear();
		for(let i=0;i<100;i++)f.fire("modify",new TFile("unrelated.py"));
		expect(vi.getTimerCount()).toBe(0);
		for(let i=0;i<100;i++)f.fire("modify",file);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(250);
		expect(f.read).toHaveBeenCalledTimes(1);
		expect(render).toHaveBeenCalledTimes(2);
		owners.forEach(owner=>owner.unload());f.index.unload();
		expect(f.listeners.size).toBe(0);
	});
	it.each([262144,262145])("loads initially and applies the manual refresh limit at %i bytes", async size => {
		const f=fixture(),file=new TFile("main.py"),owner=new Component();
		file.stat.size=size;
		const render=vi.fn(async (_file,read)=>{if(read)await read();});
		let refresh;
		const defer=vi.fn(callback=>{refresh=callback;return true;});
		await f.index.watch(()=>file,render,owner,undefined,()=>true,defer);
		expect(f.read).toHaveBeenCalledTimes(1);
		f.read.mockClear();render.mockClear();
		for(let i=0;i<20;i++)f.fire("modify",file);
		await vi.advanceTimersByTimeAsync(250);
		if(size===262144){
			expect(f.read).toHaveBeenCalledTimes(1);expect(render).toHaveBeenCalledTimes(1);
			expect(defer).not.toHaveBeenCalled();
		}else{
			expect(f.read).not.toHaveBeenCalled();expect(render).not.toHaveBeenCalled();
			expect(defer).toHaveBeenCalledTimes(1);
			await refresh();expect(f.read).toHaveBeenCalledTimes(1);expect(render).toHaveBeenCalledTimes(1);
			owner.unload();await refresh();expect(f.read).toHaveBeenCalledTimes(1);
		}
		owner.unload();f.index.unload();
	});
	it("keeps large files pending while hidden and resumes automatic updates after shrinking", async () => {
		const f=fixture(),file=new TFile("main.py"),owner=new Component();
		file.stat.size=262145;
		let visible=true;
		const render=vi.fn(async (_file,read)=>{if(read)await read();});
		const defer=vi.fn(()=>true);
		await f.index.watch(()=>file,render,owner,undefined,()=>visible,defer);
		f.read.mockClear();render.mockClear();visible=false;
		f.fire("modify",file);await vi.advanceTimersByTimeAsync(250);
		expect(defer).not.toHaveBeenCalled();expect(f.read).not.toHaveBeenCalled();
		visible=true;f.index.resume();await vi.advanceTimersByTimeAsync(250);
		expect(defer).toHaveBeenCalledTimes(1);expect(f.read).not.toHaveBeenCalled();
		file.stat.size=100;f.fire("modify",file);await vi.advanceTimersByTimeAsync(250);
		expect(defer).toHaveBeenCalledTimes(1);expect(f.read).toHaveBeenCalledTimes(1);
		owner.unload();f.index.unload();
	});
	it("consumes older queued saves when manually refreshing", async () => {
		const f=fixture(),file=new TFile("main.py"),owner=new Component();
		file.stat.size=262145;
		let refresh;
		const defer=vi.fn(callback=>{refresh=callback;return true;});
		const render=vi.fn(async (_file,read)=>{if(read)await read();});
		await f.index.watch(()=>file,render,owner,undefined,()=>true,defer);
		f.fire("modify",file);await vi.advanceTimersByTimeAsync(250);
		f.read.mockClear();render.mockClear();
		f.fire("modify",file);
		await refresh();
		expect(f.read).toHaveBeenCalledTimes(1);expect(render).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(250);expect(defer).toHaveBeenCalledTimes(1);
		owner.unload();f.index.unload();
	});
	it("does not defer a source change until the first output is ready", async () => {
		const f=fixture(),file=new TFile("main.py"),owner=new Component();
		file.stat.size=262145;
		let complete;
		const render=vi.fn(async (_file,read)=>{
			await read();
			if(!complete)await new Promise(resolve=>{complete=resolve;});
		});
		const defer=vi.fn(()=>false);
		const initial=f.index.watch(()=>file,render,owner,undefined,()=>true,defer);
		await Promise.resolve();
		f.fire("modify",file);await vi.advanceTimersByTimeAsync(250);
		expect(defer).toHaveBeenCalledTimes(1);expect(f.read).toHaveBeenCalledTimes(2);
		complete();await initial;owner.unload();f.index.unload();
	});
	it("defers hidden instances until they become visible", async () => {
		const f=fixture(),file=new TFile("main.py"),owner=new Component();
		let visible=true;
		const render=vi.fn(async (_file,read)=>{if(read)await read();});
		await f.index.watch(()=>file,render,owner,undefined,()=>visible);
		f.read.mockClear();render.mockClear();visible=false;
		f.fire("modify",file);await vi.advanceTimersByTimeAsync(250);
		expect(f.read).not.toHaveBeenCalled();expect(render).not.toHaveBeenCalled();
		visible=true;f.index.resume();await vi.advanceTimersByTimeAsync(250);
		expect(f.read).toHaveBeenCalledTimes(1);expect(render).toHaveBeenCalledTimes(1);
		owner.unload();f.index.unload();
	});

	it("clears pending work and index entries on unmount", async () => {
		const f=fixture(),file=new TFile("main.py"),owner=new Component(),render=vi.fn(async()=>{});
		await f.index.watch(()=>file,render,owner);
		f.fire("modify",file);owner.unload();
		expect(f.index.byFile.size).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(1000);
		expect(render).toHaveBeenCalledTimes(1);f.index.unload();
	});
	it("handles deletion, recreation, source rename and host moves", async () => {
		const f=fixture(),file=new TFile("main.py"),host=new TFile("note.md"),owner=new Component();
		let resolved=file;
		const render=vi.fn(async()=>{});
		await f.index.watch(()=>resolved,render,owner,host);
		resolved=null;f.fire("delete",file);await vi.advanceTimersByTimeAsync(250);
		expect(render).toHaveBeenLastCalledWith(null);
		resolved=file;f.fire("create",file);await vi.advanceTimersByTimeAsync(250);
		expect(render).toHaveBeenLastCalledWith(file,expect.any(Function));
		file.path="renamed.py";f.fire("rename",file,"main.py");await vi.advanceTimersByTimeAsync(250);
		expect(f.index.byFile.has("renamed.py")).toBe(true);
		const count=render.mock.calls.length;
		f.fire("rename",new TFile("unrelated.py"),"other.py");await vi.advanceTimersByTimeAsync(250);
		expect(render).toHaveBeenCalledTimes(count);
		host.path="folder/note.md";f.fire("rename",host,"note.md");await vi.advanceTimersByTimeAsync(250);
		expect(render).toHaveBeenCalledTimes(count+1);
		owner.unload();f.index.unload();
	});
});
