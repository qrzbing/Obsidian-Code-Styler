export { parse as parseYaml } from "yaml";

export const normalizePath = path => path.replace(/\\/g, "/");
export const MarkdownRenderer = { render: async () => {} };
export const MarkdownPreviewRenderer = {codeBlockPostProcessors: {}};
export class MarkdownView {}
export class Notice {}
export const request = async () => { throw Error("Unexpected remote request"); };
export const requestUrl = request;

export class Component {
	_children = [];
	_callbacks = [];
	addChild(child) { this._children.push(child); child.load(); return child; }
	removeChild(child) { this._children = this._children.filter(value => value !== child); child.unload(); return child; }
	register(callback) { this._callbacks.push(callback); }
	registerEvent(event) { this.register(() => event.off()); }
	registerDomEvent(element, type, callback) {
		element.addEventListener(type,callback);
		this.register(() => element.removeEventListener(type,callback));
	}
	load() {}
	unload() {
		this.onunload?.();
		for (const child of this._children.splice(0)) child.unload();
		for (const callback of this._callbacks.splice(0)) callback();
	}
}
export class TFile {
	constructor(path) { this.path = path; this.name = path.split("/").pop(); this.extension = path.split(".").pop(); this.stat = {size:0}; }
}
export class MarkdownRenderChild extends Component {
	constructor(containerEl) { super(); this.containerEl = containerEl; }
}
