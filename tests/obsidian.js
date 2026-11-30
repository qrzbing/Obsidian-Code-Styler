export { parse as parseYaml } from "yaml";

export const normalizePath = path => path.replace(/\\/g, "/");
export const MarkdownRenderer = { render: async () => {} };
export const MarkdownPreviewRenderer = {codeBlockPostProcessors: {}};
export class MarkdownView {}
export class Notice {}
export const request = async () => { throw Error("Unexpected remote request"); };
export const requestUrl = request;
