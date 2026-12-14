import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Buffer } from "node:buffer";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, sep } from "node:path";

const SOFT_LIMIT = 24 * 1024;
const CONTEXT = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];
const MANIFESTS = [
	"package.json", "pyproject.toml", "setup.py", "Cargo.toml", "go.mod", "CMakeLists.txt",
	"pom.xml", "build.gradle", "build.gradle.kts", "composer.json", "Package.swift", "deno.json",
];
const entry = (dir: string, name: string) => lstatSync(join(dir, name), { throwIfNoEntry: false });
const hasContext = (dir: string) => CONTEXT.some(name => entry(dir, name));
const hasManifest = (dir: string) => MANIFESTS.some(name => entry(dir, name)?.isFile());

// Only write in the launch directory, never in a parent. A nested Git worktree
// owns its scope; a package inside a monorepo is not by itself a second root.
function isProjectRoot(dir: string): boolean {
	const home = realpathSync(homedir());
	if (dir === home || dir === dirname(dir) || /^(Desktop|Downloads|Documents|桌面|下载|文档)$/i.test(basename(dir))) return false;
	if (dir.split(sep).some(part => /^(\.pi|\.agents|\.git|node_modules|\.venv|site-packages|vendor)$/i.test(part))) return false;
	const git = entry(dir, ".git");
	if (git?.isDirectory() || git?.isFile()) return true;
	if (!hasManifest(dir)) return false;
	for (let parent = dirname(dir); parent !== home && parent !== dirname(parent); parent = dirname(parent)) {
		if (entry(parent, ".git") || hasContext(parent) || hasManifest(parent)) return false;
	}
	return true;
}

// The final Markdown section is shared by the native /init prompt and auto-create.
function skeleton(): string {
	const prompt = readFileSync(new URL("./prompts/init.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
	const start = prompt.indexOf("\n# AGENTS.md\n");
	if (start < 0) throw new Error("prompts/init.md 缺少项目模板");
	return prompt.slice(start + 1);
}

export default function (pi: ExtensionAPI) {
	let created: string | undefined;
	let checked = false;
	pi.on("session_start", (_event, ctx) => {
		created = undefined;
		checked = false;
		if (ctx.mode !== "tui" || !ctx.hasUI || !ctx.isProjectTrusted()) return;
		if (process.argv.includes("--no-context-files") || process.argv.includes("-nc")) return;
		try {
			const dir = realpathSync(ctx.cwd);
			if (hasContext(dir) || !isProjectRoot(dir)) return;
			const path = join(dir, "AGENTS.md");
			writeFileSync(path, skeleton(), { encoding: "utf8", flag: "wx" });
			created = path;
			ctx.ui.notify("已创建项目说明：" + path, "info");
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== "EEXIST") ctx.ui.notify("未创建项目说明：" + String(err), "warning");
		}
	});

	pi.on("before_agent_start", (event, ctx) => {
		const files = event.systemPromptOptions.contextFiles;
		// Pi snapshots context before session_start. Bridge only the file created
		// in this session until reload. Never append a separate maintenance prompt.
		if (created && !files.some(file => file.path === created)) {
			try {
				if (entry(dirname(created), "AGENTS.override.md") || !lstatSync(created).isFile()) created = undefined;
				else files.push({ path: created, content: readFileSync(created, "utf8") });
			} catch {
				created = undefined;
			}
		}
		if (checked || !ctx.hasUI) return;
		checked = true;
		const large: string[] = [];
		for (const { path, content } of files) {
			if (!/^AGENTS(?:\.override)?\.md$/i.test(basename(path))) continue;
			const bytes = Buffer.byteLength(content, "utf8");
			if (bytes >= SOFT_LIMIT) large.push(path + " (" + (bytes / 1024).toFixed(1) + " KiB)");
		}
		if (large.length) ctx.ui.notify("项目说明已达 24 KiB，建议精简：\n" + large.join("\n"), "warning");
	});
}
