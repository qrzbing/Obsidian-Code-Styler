import { Component, MarkdownRenderer } from "obsidian";
import type CodeStylerPlugin from "./main";
import type { Reference } from "./Parsing/ReferenceParsing";
import { adjustReference, CodeblockParameters } from "./Parsing/CodeblockParsing";
import { remakeCodeblocks } from "./ReadingView";

const renders = new WeakMap<HTMLElement, HTMLElement>();

export function renderReference(load: () => Promise<Reference>, target: HTMLElement, parameters: CodeblockParameters,
	sourcePath: string, plugin: CodeStylerPlugin, owner: Component = plugin, active = () => true): Promise<void> {
	return renderCodeblock(async () => {
		const reference = await load();
		adjustReference(parameters,reference);
		return reference;
	},target,parameters,sourcePath,plugin,owner,active);
}

export async function renderCodeblock(load: () => Promise<{code: string, copyText?: string}>, target: HTMLElement, parameters: CodeblockParameters,
	sourcePath: string, plugin: CodeStylerPlugin, owner: Component = plugin, active = () => true): Promise<void> {
	const staging = createDiv({cls: "code-styler-rendering"});
	renders.set(target,staging);
	const isCurrent = () => active() && renders.get(target) === staging;
	try {
		const reference = await load();
		if (!isCurrent()) return;
		await MarkdownRenderer.render(plugin.app,reference.code,staging,sourcePath,owner);
		if (!isCurrent()) return;
		await remakeCodeblocks(Array.from(staging.querySelectorAll("pre:not(.frontmatter)")),[parameters],sourcePath,true,false,plugin,{owner,isCurrent});
		if (!isCurrent()) return;
		if (typeof reference.copyText !== "undefined") {
			const native = staging.querySelector("pre > button.copy-code-button");
			if (native) {
				const button = native.cloneNode(true) as HTMLButtonElement;
				native.replaceWith(button);
				const text = reference.copyText;
				owner.registerDomEvent(button,"click",() => { void navigator.clipboard.writeText(text); });
			}
		}
		target.classList.toggle("code-styler-pre-parent",staging.classList.contains("code-styler-pre-parent"));
		target.replaceChildren(...Array.from(staging.childNodes));
	} finally {
		if (renders.get(target) === staging) renders.delete(target);
	}

}
