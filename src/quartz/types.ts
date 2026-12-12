import type { Element, ElementContent, Root as HastRoot } from "hast";

export interface QuartzBuildCtx {
	argv: {
		directory: string;
		[key: string]: unknown;
	};
	[key: string]: unknown;
}

export interface QuartzVFile {
	path?: string;
	value?: string | Uint8Array;
	data: {
		filePath?: string;
		relativePath?: string;
		frontmatter?: Record<string, unknown>;
		codeStylerReferences?: Record<string, SerializedReferenceRenderPlan>;
		[key: string]: unknown;
	};
}

export interface MdastPosition {
	start?: { offset?: number };
	end?: { offset?: number };
}

export interface MdastNode {
	type: string;
	lang?: string | null;
	meta?: string | null;
	value?: string;
	url?: string;
	embedded?: boolean;
	path?: string;
	heading?: string;
	alias?: string;
	children?: Array<MdastNode>;
	data?: Record<string, unknown>;
	position?: MdastPosition;
}

export interface QuartzStaticResources {
	css?: Array<{ content: string; inline?: boolean }>;
	js?: Array<{ script: string; loadTime: "beforeDOMReady" | "afterDOMReady"; contentType: "inline" | "external" }>;
}

export interface QuartzTransformerPluginInstance {
	name: string;
	markdownPlugins?: (ctx: QuartzBuildCtx) => Array<unknown>;
	htmlPlugins?: (ctx: QuartzBuildCtx) => Array<unknown>;
	externalResources?: (ctx: QuartzBuildCtx) => QuartzStaticResources;
}

export type QuartzTransformerPlugin<Options = undefined> = (opts?: Options) => QuartzTransformerPluginInstance;

export type LanguageTagDisplay = "always" | "if_header_shown" | "none";

export interface CodeStylerQuartzOptions {
	showLineNumbers: boolean;
	showEmbedLineNumbers: boolean;
	enableCodeEmbeds: boolean;
	showHeader: boolean;
	showLanguageTag: LanguageTagDisplay;
	foldPlaceholder: string;
	unwrapLines: boolean;
	alternativeHighlights: Record<string, string>;
	externalReferenceCacheDir: string;
}

export const DEFAULT_QUARTZ_OPTIONS: CodeStylerQuartzOptions = {
	showLineNumbers: true,
	showEmbedLineNumbers: false,
	enableCodeEmbeds: true,
	showHeader: true,
	showLanguageTag: "if_header_shown",
	foldPlaceholder: "Folded Code",
	unwrapLines: true,
	alternativeHighlights: {},
	externalReferenceCacheDir: ".obsidian/plugins/code-styler/reference-files",
};

export interface SerializedDisplayRow {
	kind: "line" | "ellipsis";
	sourceLineNumber?: number;
	displayLineNumber?: number;
	defaultHighlight?: boolean;
	alternativeHighlights?: Array<string>;
}

export interface SerializedReferenceRenderPlan {
	id: string;
	title: string;
	titleTooltip: string;
	linkHref?: string;
	linkExternal?: boolean;
	displayLanguage: string;
	shikiLanguage: string;
	showLineNumbers: boolean;
	foldEnabled: boolean;
	foldPlaceholder: string;
	wrapMode: "wrap" | "unwrap" | "unwrap-inactive";
	copyText: string;
	rows: Array<SerializedDisplayRow>;
	hasReferenceLines: boolean;
}

export type HastElement = Element;
export type HastElementContent = ElementContent;
export type HastRootNode = HastRoot;
