import { Component, editorInfoField, editorLivePreviewField, MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, setIcon } from "obsidian";
import { syntaxTree } from "@codemirror/language";
import { EditorState, Prec, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type CodeStylerPlugin from "./main";
import { codeEmbedLanguage, codeEmbedTarget, parseCodeEmbedOptions } from "./Parsing/CodeEmbedParsing";
import { createCodeblockParameters } from "./Parsing/CodeblockParsing";
import { prepareReferenceContent } from "./Referencing";
import { renderReference } from "./ReferenceRendering";
import { CODE_EMBED_AUTO_REFRESH_LIMIT, CodeEmbedRefreshing } from "./CodeEmbedRefreshing";

const embedClass = "code-styler-embed";
interface Embed {path: string; alias: string; language: string}

export function registerCodeEmbeds(plugin: CodeStylerPlugin): void {
	const refreshing = plugin.addChild(new CodeEmbedRefreshing(plugin));
	const readingOwners = new Set<MarkdownRenderChild>();
	const ignored = (path: string) => plugin.app.metadataCache.getCache(path)?.frontmatter?.["code-styler-ignore"] === true;
	function describe(value: string, sourcePath: string): Embed | undefined {
		const target = codeEmbedTarget(value);
		if (!target) return;
		const file = plugin.app.metadataCache.getFirstLinkpathDest(target.path,sourcePath);
		const language = codeEmbedLanguage(file?.path ?? target.path);
		if (language) return {...target,language};
	}

	function mount(target: HTMLElement, embed: Embed, sourcePath: string, owner: Component, view?: EditorView): Promise<void> {
		const host = plugin.app.vault.getFileByPath(sourcePath) ?? undefined;
		let alive = true, generation = 0;
		let displayed: Component | undefined, pending: Component | undefined;
		let refreshSource: (() => Promise<void>) | undefined;
		owner.register(() => { alive = false; generation++; });
		function defer(refresh: () => Promise<void>): boolean {
			if (!alive || !displayed) return false;
			// A newer save must invalidate any manual read still in progress.
			if (pending) {
				generation++;
				owner.removeChild(pending);
				pending = undefined;
			}
			refreshSource = refresh;
			target.dataset.codeStylerStale = "true";
			let button = target.querySelector<HTMLButtonElement>(".code-styler-embed-refresh");
			if (!button) {
				button = document.createElement("button");
				button.type = "button";
				button.className = "code-styler-embed-refresh clickable-icon";
				button.title = "Source changed — refresh code";
				button.setAttribute("aria-label",button.title);
				setIcon(button,"refresh-cw");
				(target.querySelector(".code-styler-header-container") ?? target).prepend(button);
				const control = button;
				displayed.registerDomEvent(control,"click",async () => {
					if (control.disabled) return;
					control.disabled = true;
					try { await refresh(); }
					finally { if (alive && control.isConnected && !pending) control.disabled = false; }
				});
				view?.requestMeasure();
			}
			button.disabled = false;
			return true;
		}
		return refreshing.watch(() => plugin.app.metadataCache.getFirstLinkpathDest(embed.path,host?.path ?? sourcePath),async (file,read) => {
			const revision = ++generation;
			if (pending) owner.removeChild(pending);
			const rendering = owner.addChild(new Component());
			pending = rendering;
			let live = true;
			rendering.register(() => { live = false; });
			const current = () => alive && live && generation === revision;
			const previous = target.querySelector("pre.code-styler-pre");
			const parameters = createCodeblockParameters();
			let failed = false;
			const load = async () => {
				try {
					const parsed = parseCodeEmbedOptions(embed.alias,embed.language,plugin.settings.currentTheme);
					Object.assign(parameters,parsed.parameters);
					if (!file || !read) throw Error(`Local File does not exist at ${embed.path}`);
					const content = (await read()).replace(/\r\n?/g,"\n");
					return prepareReferenceContent(content,{path:file.path,language:embed.language,code:"",lines:parsed.lines,copyText:content});
				} catch (error) {
					failed = true;
					return {path:embed.path,language:embed.language,code:`> [!error] ${String(error instanceof Error ? error.message : error).replace(/\n/g,"\n>")}`};
				}
			};
			try {
				await renderReference(load,target,parameters,host?.path ?? sourcePath,plugin,rendering,current);
			} catch (error) {
				failed = true;
				if (current()) target.replaceChildren(createDiv({cls:"code-styler-embed-error",text:String(error)}));
			}
			if (!current()) return;
			if (previous) target.querySelector("pre.code-styler-pre")?.classList.toggle("code-styler-folded",previous.classList.contains("code-styler-folded"));
			if (displayed) owner.removeChild(displayed);
			displayed = rendering;
			pending = undefined;
			delete target.dataset.codeStylerStale;
			if (failed && file && file.stat.size > CODE_EMBED_AUTO_REFRESH_LIMIT && refreshSource) defer(refreshSource);
			else refreshSource = undefined;
			view?.requestMeasure();
		},owner,host,() => target.isConnected && target.isShown(),defer);
	}

	function reading(element: HTMLElement, context: MarkdownPostProcessorContext): Promise<unknown> | void {
		if (!context.sourcePath || context.frontmatter?.["code-styler-ignore"] === true || ignored(context.sourcePath) || element.closest(`.${embedClass}, .code-styler-rendering`)) return;
		const targets = [...(element.matches(".internal-embed[src]") ? [element] : []),...Array.from(element.querySelectorAll<HTMLElement>(".internal-embed[src]"))];
		const tasks: Promise<void>[] = [];
		for (const target of targets) {
			if (target.classList.contains("is-loaded")) continue;
			const embed = describe((target.getAttribute("src") ?? "") + "|" + (target.getAttribute("alt") ?? ""),context.sourcePath);
			if (!embed) continue;
			const classes = target.className, children = Array.from(target.childNodes);
			// Claim synchronously, before Obsidian initializes its generic file click handler.
			target.classList.add(embedClass,"is-loaded");
			const owner = new MarkdownRenderChild(target);
			readingOwners.add(owner);
			owner.register(() => {
				readingOwners.delete(owner);
				if (target.isConnected) {
					target.className = classes;
					target.replaceChildren(...children);
				}
			});
			context.addChild(owner);
			tasks.push(mount(target,embed,context.sourcePath,owner));
		}
		return Promise.all(tasks);
	}
	plugin.registerMarkdownPostProcessor(reading);

	class CodeEmbedWidget extends WidgetType {
		private owner?: Component;
		constructor(readonly embed: Embed, readonly sourcePath: string, readonly from: number, readonly to: number, readonly configuration: string) { super(); }
		eq(other: CodeEmbedWidget): boolean {
			return this.sourcePath === other.sourcePath && this.from === other.from && this.to === other.to && this.embed.path === other.embed.path && this.embed.alias === other.embed.alias && this.configuration === other.configuration;
		}
		toDOM(view: EditorView): HTMLElement {
			const root = createDiv({cls:`${embedClass} cm-embed-block markdown-rendered interactive-child`});
			const content = root.appendChild(createDiv());
			const owner = this.owner = plugin.addChild(new Component());
			void mount(content,this.embed,this.sourcePath,owner,view);
			const actions = root.appendChild(createDiv({cls:"embed-actions"}));
			const edit = actions.appendChild(document.createElement("button"));
			edit.className = "clickable-icon embed-action edit-block-button";
			edit.setAttribute("aria-label","Edit embed");
			setIcon(edit,"pencil");
			owner.registerDomEvent(edit,"click",() => {
				view.dispatch({selection:{anchor:this.from,head:this.to}});
				view.focus();
			});
			return root;
		}
		destroy(): void {
			if (this.owner) plugin.removeChild(this.owner);
			this.owner = undefined;
		}
	}

	function build(state: EditorState): DecorationSet {
		const sourcePath = state.field(editorInfoField,false)?.file?.path;
		if (!sourcePath || !state.field(editorLivePreviewField,false) || ignored(sourcePath)) return Decoration.none;
		const decorations: Array<ReturnType<Decoration["range"]>> = [];
		let configuration: string | undefined;
		syntaxTree(state).iterate({enter(node) {
			if (!node.name.includes("formatting-embed") || !node.name.includes("link-start")) return;
			const line = state.doc.lineAt(node.from);
			const end = line.text.indexOf("]]",node.to - line.from);
			if (end < 0) return;
			const to = line.from + end + 2;
			const value = state.doc.sliceString(node.from + 3,to - 2);
			if (value.includes("[[")) return;
			const embed = describe(value,sourcePath);
			if (!embed || state.selection.ranges.some(range => range.from <= to && range.to >= node.from)) return;
			const standalone = node.from === line.from && !line.text.slice(end + 2).trim();
			const rangeEnd = standalone ? line.to : to;
			configuration ??= JSON.stringify([plugin.settings.currentTheme.settings,Object.keys(plugin.settings.currentTheme.colours.light.highlights.alternativeHighlights),plugin.settings.excludedLanguages]);
			decorations.push(Decoration.replace({widget:new CodeEmbedWidget(embed,sourcePath,node.from,to,configuration),block:standalone,
				...(standalone && rangeEnd === state.doc.length ? {inclusiveEnd:false} : {})}).range(node.from,rangeEnd));
		}});
		return Decoration.set(decorations,true);
	}
	const field = StateField.define<DecorationSet>({
		create:build,
		update(value,transaction) {
			return transaction.docChanged || transaction.selection || transaction.reconfigured || transaction.effects.length || syntaxTree(transaction.startState) !== syntaxTree(transaction.state) ? build(transaction.state) : value;
		},
		provide:value => EditorView.decorations.from(value),
	});
	plugin.registerEditorExtension(Prec.highest(field));
	plugin.registerEditorExtension(ViewPlugin.define(() => ({update:() => refreshing.resume()})));
	plugin.register(() => {
		const targets = Array.from(readingOwners,owner => owner.containerEl);
		for (const owner of readingOwners) owner.unload();
		readingOwners.clear();
		// Rebuild native reading embeds after our postprocessor has been unregistered.
		queueMicrotask(() => plugin.app.workspace.iterateAllLeaves(leaf => {
			const view = leaf.view;
			if (view instanceof MarkdownView && targets.some(target => view.contentEl.contains(target))) view.previewMode.rerender(true);
		}));
	});
}
