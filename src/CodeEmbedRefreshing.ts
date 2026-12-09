import { Component, TFile } from "obsidian";
import type CodeStylerPlugin from "./main";

export const CODE_EMBED_AUTO_REFRESH_LIMIT = 256 * 1024;

interface Subscription {
	resolve: () => TFile | null;
	render: (file: TFile | null, read?: () => Promise<string>) => Promise<void>;
	path?: string;
	host?: TFile;
	active: () => boolean;
	defer?: (refresh: () => Promise<void>) => boolean;
	cancelled?: boolean;
}

export class CodeEmbedRefreshing extends Component {
	private byFile = new Map<string,Set<Subscription>>();
	private unresolved = new Set<Subscription>();
	private pending = new Set<Subscription>();
	private dormant = new Set<Subscription>();
	private timer?: number;

	constructor(private plugin: CodeStylerPlugin) {
		super();
		const vault = plugin.app.vault;
		this.registerEvent(vault.on("modify",file => this.changed(file.path)));
		this.registerEvent(vault.on("delete",file => this.changed(file.path)));
		this.registerEvent(vault.on("rename",(file,oldPath) => {
			for (const [path,entries] of this.byFile) for (const entry of entries)
				if (path === oldPath || path.startsWith(oldPath + "/") || entry.host === file || entry.host?.path.startsWith(file.path + "/")) this.schedule(entry);
			for (const entry of this.unresolved) if (entry.host === file || entry.resolve()) this.schedule(entry);
		}));
		this.registerEvent(vault.on("create",file => {
			if (!(file instanceof TFile)) return;
			for (const entry of this.unresolved) if (entry.resolve()?.path === file.path) this.schedule(entry);
		}));
		this.registerEvent(plugin.app.workspace.on("active-leaf-change",() => this.resume()));
		this.registerEvent(plugin.app.workspace.on("layout-change",() => this.resume()));
	}

	watch(resolve: Subscription["resolve"], render: Subscription["render"], owner: Component, host?: TFile, active = () => true, defer?: Subscription["defer"]): Promise<void> {
		const entry: Subscription = {resolve,render,host,active,defer};
		owner.register(() => {
			entry.cancelled = true;
			this.remove(entry);
			this.pending.delete(entry);
			if (!this.pending.size && this.timer !== undefined) {
				window.clearTimeout(this.timer);
				this.timer = undefined;
			}
		});
		return this.refresh([entry],true);
	}

	resume(): void {
		for (const entry of this.dormant) if (entry.active()) {
			this.dormant.delete(entry);
			this.schedule(entry);
		}
	}

	private remove(entry: Subscription): void {
		if (entry.path) {
			const entries = this.byFile.get(entry.path);
			entries?.delete(entry);
			if (!entries?.size) this.byFile.delete(entry.path);
		}
		this.unresolved.delete(entry);
		this.dormant.delete(entry);
	}

	private changed(path: string): void {
		for (const entry of this.byFile.get(path) ?? []) this.schedule(entry);
	}

	private schedule(entry: Subscription): void {
		this.pending.add(entry);
		if (this.timer !== undefined) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => {
			this.timer = undefined;
			const entries = Array.from(this.pending);
			this.pending.clear();
			void this.refresh(entries);
		},250);
	}

	private async refresh(entries: Subscription[], force = false): Promise<void> {
		if (force) {
			for (const entry of entries) this.pending.delete(entry);
			if (!this.pending.size && this.timer !== undefined) {
				window.clearTimeout(this.timer);
				this.timer = undefined;
			}
		}
		const reads = new Map<string,Promise<string>>();
		await Promise.allSettled(entries.map(entry => {
			if (entry.cancelled) return;
			if (!force && !entry.active()) {
				this.dormant.add(entry);
				return;
			}
			this.remove(entry);
			const file = entry.resolve();
			entry.path = file?.path;
			if (!file) {
				this.unresolved.add(entry);
				return entry.render(null);
			}
			let subscribers = this.byFile.get(file.path);
			if (!subscribers) this.byFile.set(file.path,subscribers = new Set());
			subscribers.add(entry);
			if (!force && file.stat.size > CODE_EMBED_AUTO_REFRESH_LIMIT && entry.defer?.(() => this.refresh([entry],true))) return;
			return entry.render(file,() => {
				let content = reads.get(file.path);
				if (!content) reads.set(file.path,content = this.plugin.app.vault.read(file));
				return content;
			});
		}));
	}

	onunload(): void {
		if (this.timer !== undefined) window.clearTimeout(this.timer);
		this.timer = undefined;
		this.byFile.clear();
		this.unresolved.clear();
		this.pending.clear();
		this.dormant.clear();
	}
}
