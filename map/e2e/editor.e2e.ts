import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, mkdir, copyFile, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";

const root = fileURLToPath(new URL("../../", import.meta.url));
let directory: string;
let server: ChildProcess;
let base: string;
let logs: string;
let initial: string;
let binary: string;
const environment = () => {
	const env = {
		...process.env,
		SCRYR_SQLITE_PATH: resolve(directory, "scryr.db"),
		AUTH_MODE: "local",
	};
	for (const key of [
		"DATABASE_URL",
		"TURSO_DATABASE_URL",
		"TURSO_AUTH_TOKEN",
		"CLERK_SECRET_KEY",
		"SCRYR_TOKEN",
		"SCRYR_API_TOKEN",
		"SCRYR_ENDPOINT",
		"SCRYR_GRAPHQL_URL",
		"SCRYR_CLERK_ORG_ID",
	])
		delete env[key as keyof typeof env];
	return env;
};
async function port() {
	const listener = createServer();
	await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
	const address = listener.address();
	if (!address || typeof address === "string") throw new Error("No port");
	await new Promise<void>((resolve, reject) =>
		listener.close((error) => (error ? reject(error) : resolve())),
	);
	return address.port;
}
async function launch(
	request: APIRequestContext,
	serverOnly = false,
	watch = false,
	entrypoint = "index.scry",
) {
	const bindPort = await port();
	base = `http://127.0.0.1:${bindPort}`;
	logs = "";
	server = spawn(
		binary,
		[
			"serve",
			"--host",
			"127.0.0.1",
			"--port",
			String(bindPort),
			...(serverOnly
				? ["--server-only"]
				: ["--no-open", "--path", entrypoint, ...(watch ? ["--watch"] : [])]),
		],
		{ cwd: directory, env: environment(), stdio: ["ignore", "pipe", "pipe"] },
	);
	server.stdout?.on("data", (data) => (logs += data));
	server.stderr?.on("data", (data) => (logs += data));
	await expect
		.poll(
			async () => {
				try {
					return (await request.get(`${base}/ready`)).status();
				} catch {
					return 0;
				}
			},
			{ timeout: 60_000, message: "standalone server starts" },
		)
		.toBe(200);
	await expect
		.poll(
			async () => {
				const result = await gql(request, "{ scryrMaps { scryIdentifier } }");
				return result.data?.scryrMaps?.length ?? 0;
			},
			{ timeout: 90_000, message: "serve publishes the initial file" },
		)
		.toBeGreaterThan(0);
}
async function stop() {
	if (!server || server.exitCode !== null) return;
	await new Promise<void>((resolve) => {
		server.once("exit", () => resolve());
		server.kill("SIGTERM");
	});
}
async function gql(request: APIRequestContext, query: string, variables = {}) {
	return (
		await request.post(`${base}/graphql`, {
			headers: { origin: base },
			data: { query, variables },
		})
	).json();
}
async function openEditor(page: Page) {
	await page.goto(base);
	await expect(page.getByRole("region", { name: "Manifest source editor" })).toBeVisible();
	await expect(page.locator(".cm-content")).toContainText("from scryr");
}
async function run(page: Page, code: string, location: "disk" | "cloud") {
	await page.locator(".cm-content").fill(code);
	await page.getByRole("button", { name: "Save and Run", exact: true }).click();
	await expect(
		page.getByRole("status").filter({ hasText: /Saved to .*Diagram updated|Run failed/ }),
	).toBeVisible({ timeout: 120_000 });
	expect(await page.getByRole("log").innerText()).not.toContain("Error:");
	await expect(
		page.getByRole("status").filter({ hasText: `Saved to ${location} · Diagram updated` }),
	).toBeVisible();
}
test.beforeEach(async ({ page }) => {
	page.on("dialog", (dialog) => dialog.accept());
	directory = await mkdtemp(resolve(tmpdir(), "scryr-editor-e2e-"));
	binary = resolve(directory, process.platform === "win32" ? "scryr.exe" : "scryr");
	await copyFile(resolve(root, "crystal/target/release/scryr"), binary);
	initial = await readFile(resolve(root, "manifest/tests/samples/mern/index.scry"), "utf8");
	await writeFile(resolve(directory, "index.scry"), initial);
});
// Playwright requires fixture arguments to be destructured, including an empty fixture list.
// oxlint-disable-next-line eslint/no-empty-pattern
test.afterEach(async ({}, info) => {
	await stop();
	if (info.status !== info.expectedStatus)
		await info.attach("server.log", { body: logs, contentType: "text/plain" });
	await rm(directory, { recursive: true, force: true });
});
test("standalone Map previews a dock theme and writes it to the selected diagram on request", async ({
	page,
	request,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	await writeFile(
		resolve(directory, "index.scry"),
		[
			"from scryr import Diagram, Manifest",
			"",
			'api = Manifest(title="API")',
			'overview = Diagram(title="Overview", manifests=[api])',
			'details = Diagram(title="Details", manifests=[api])',
			"",
		].join("\n"),
	);
	await launch(request);
	const sourceBeforePreview = await readFile(resolve(directory, "index.scry"), "utf8");
	await openEditor(page);
	await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toHaveCount(0, {
		timeout: 30_000,
	});
	await expect(page.locator("canvas").first()).toBeAttached();
	const palette = page.getByRole("button", { name: "Choose diagram theme" });
	await palette.press("Enter");
	await expect(page.getByRole("button", { name: /Luminous Crystal/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await page.getByRole("button", { name: /Sunken Sanctuary/ }).press("Enter");
	await expect(page.getByRole("button", { name: /Sunken Sanctuary/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.locator("html")).toHaveCSS("--diagram-background", "#031d37");
	await expect(page.locator(".cm-content")).toContainText("theme=Diagram.Theme.SUNKEN_SANCTUARY");
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toBe(sourceBeforePreview);
	await page.getByRole("checkbox", { name: "Update index.scry" }).press("Space");
	await expect(page.getByRole("status").filter({ hasText: "Theme saved" })).toBeVisible({
		timeout: 120_000,
	});
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toContain(
		"theme=Diagram.Theme.SUNKEN_SANCTUARY,",
	);
	await expect
		.poll(async () =>
			(await gql(request, "{ scryrMaps { theme } }")).data.scryrMaps.filter(
				(map: { theme: string | null }) => map.theme !== null,
			),
		)
		.toEqual([{ theme: "SunkenSanctuary" }]);
	await page.reload();
	await palette.press("Enter");
	await expect(page.getByRole("button", { name: /Sunken Sanctuary/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.locator("html")).toHaveCSS("--diagram-background", "#031d37");
	await palette.press("Enter");
	// Allow asynchronous font loads and the first full scene render to complete.
	await page.waitForTimeout(3000);
	await expect(page.getByText("Map render failed.", { exact: true })).toHaveCount(0);
	await expect(page.locator("canvas").first()).toBeAttached();
	expect(errors).toEqual([]);
	await page.screenshot({ path: test.info().outputPath("sunken-sanctuary.png") });
});
test("standalone serve edits disk, refreshes fresh blocks, survives restart, and protects invalid/conflicting drafts", async ({
	page,
	request,
}) => {
	await launch(request);
	await openEditor(page);
	const changed = initial
		.replace("from scryr import (", "from scryr import (\n    CardType,")
		.replace('title="React it all yo",', 'title="Console Web",\n    card_types=[CardType.HEALTH],');
	await run(page, changed, "disk");
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toContain("Console Web");
	const blocks = await gql(request, "{ blocks { name cards { ... on HealthCard { type } } } }");
	expect(blocks.errors).toBeUndefined();
	expect(
		blocks.data.blocks.find((block: { name: string }) => block.name === "Console Web"),
	).toEqual({ name: "Console Web", cards: [{ type: "HEALTH" }] });
	await run(page, changed.replaceAll("Console Web", "Console Web Again"), "disk");
	await page
		.locator(".cm-content")
		.fill(`${changed}\ndef invalid_native() -> None:\n    unused = 1\n`);
	await page.getByRole("button", { name: "Save and Run", exact: true }).click();
	await expect(page.getByRole("status").filter({ hasText: "Run failed" })).toBeVisible({
		timeout: 120_000,
	});
	await expect(page.getByRole("log")).toContainText("F841");
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toContain("Console Web Again");
	await page.locator(".cm-content").fill("while True:\n    pass\n");
	await page.getByRole("button", { name: "Save and Run", exact: true }).click();
	await page.getByRole("button", { name: "Cancel run", exact: true }).click();
	await expect(page.getByRole("log")).toContainText("Execution cancelled");
	await page.locator(".cm-content").fill("this is invalid Python !!!");
	await page.getByRole("button", { name: "Save and Run", exact: true }).click();
	await expect(page.getByRole("status").filter({ hasText: "Run failed" })).toBeVisible({
		timeout: 120_000,
	});
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toContain("Console Web Again");
	await writeFile(
		resolve(directory, "index.scry"),
		changed.replaceAll("Console Web", "External Web"),
	);
	await expect(page.getByRole("alert")).toContainText("Source changed elsewhere");
	await expect(page.getByRole("button", { name: "Save and Run", exact: true })).toBeDisabled();
	await stop();
	await launch(request);
	await page.goto(base);
	await openEditor(page);
	// CodeMirror renders only visible lines; scroll to the manifest title.
	await page.locator(".cm-content").press("PageDown");
	await expect(page.locator(".cm-content")).toContainText("External Web");
	await expect(page.locator("canvas").first()).toBeVisible();
	await page.screenshot({ path: test.info().outputPath("standalone-editor.png") });
});
test("stored-source editing through server-only saves all source without touching disk", async ({
	page,
	request,
}) => {
	await writeFile(resolve(directory, "labels.scry"), 'SUFFIX = ""\n');
	initial = `from labels import SUFFIX\n${initial.replace('"React it all yo"', '"React it all yo" + SUFFIX')}`;
	await writeFile(resolve(directory, "index.scry"), initial);
	await launch(request); // seed a source snapshot using the real CLI
	await stop();
	const diskBefore = await readFile(resolve(directory, "index.scry"), "utf8");
	await launch(request, true);
	await openEditor(page);
	await run(page, initial.replaceAll("React it all yo", "Stored Web"), "cloud");
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toBe(diskBefore);
	await page.reload();
	await expect(page.getByRole("region", { name: "Manifest source editor" })).toBeVisible();
	await expect(page.locator(".cm-content")).toContainText("Stored Web");
	const denied = await request.post(`${base}/graphql`, {
		headers: { origin: "https://untrusted.example" },
		data: { query: 'query { manifestDocument(identifier: "mern_diagram") }' },
	});
	expect((await denied.json()).errors).toBeTruthy();
});
test("serve watch reloads external source and preserves a dirty browser draft", async ({
	page,
	request,
}) => {
	await launch(request, false, true);
	await openEditor(page);
	const entrypoint = resolve(directory, "index.scry");
	const editor = page.locator(".cm-content");
	await writeFile(
		entrypoint,
		`# Watched update
${initial}`,
	);
	await expect(editor).toContainText("Watched update", { timeout: 60_000 });

	await editor.fill(`# Browser draft
${initial}`);
	await writeFile(
		entrypoint,
		`# Second watched update
${initial}`,
	);
	await expect(page.getByRole("alert")).toContainText("Your draft is retained", {
		timeout: 60_000,
	});
	await page.locator(".cm-scroller").evaluate((element) => {
		element.scrollTop = 0;
	});
	await expect(editor).toContainText("Browser draft");
	await page.getByRole("button", { name: "Reload source" }).click();
	await expect(editor).toContainText("Second watched update");
	await run(page, initial.replaceAll("React it all yo", "Browser Web"), "disk");
	await page.waitForTimeout(2000);
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toContain("Browser Web");
});

test("nested entrypoint preserves project tooling configuration and only writes the registered file", async ({
	page,
	request,
}) => {
	await mkdir(resolve(directory, "services"));
	await writeFile(resolve(directory, "services/index.scry"), initial);
	await writeFile(resolve(directory, "pyproject.toml"), "[tool.ruff]\nline-length = 120\n");
	await launch(request, false, false, "services/index.scry");
	await openEditor(page);
	await run(page, initial.replaceAll("React it all yo", "Nested Web"), "disk");
	expect(await readFile(resolve(directory, "services/index.scry"), "utf8")).toContain("Nested Web");
	expect(await readFile(resolve(directory, "index.scry"), "utf8")).toBe(initial);
	const source = await gql(request, '{ manifestDocument(identifier: "mern_diagram") }');
	expect(source.data.manifestDocument.folderPath).toBe("services");
	expect(source.data.manifestDocument.local).toBe(true);
});

test("multiline manifest and diagram calls fold without editing the source", async ({
	page,
	request,
}) => {
	await writeFile(
		resolve(directory, "index.scry"),
		'from scryr import Diagram, Manifest\napi = Manifest(\n    title="API",\n)\n' +
			'overview = Diagram(\n    title="Overview",\n    manifests=[api],\n)\n',
	);
	await launch(request);
	await openEditor(page);
	const folds = page.locator(".cm-foldGutter [title='Fold line']");
	await expect(folds).toHaveCount(2);
	await folds.first().click();
	await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(1);
	await folds.first().click();
	await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(2);
	await page.locator(".cm-content").press("Control+Alt+]");
	await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(0);
	await expect(
		page.getByRole("region", { name: "Manifest source editor" }).locator("header"),
	).not.toContainText("*");
});

test("console controls align and the diagram menu stays above the editor", async ({
	page,
	request,
}) => {
	await launch(request);
	await openEditor(page);
	const panel = page.getByRole("region", { name: "Manifest source editor" });
	const footer = panel.locator("footer");
	const runButton = footer.getByRole("button", { name: "Save and Run", exact: true });
	const reload = footer.getByRole("button", { name: "Reload source" });
	await expect(runButton).toBeVisible();
	await expect(reload).toBeVisible();
	for (const width of [1280, 600]) {
		await page.setViewportSize({ width, height: 720 });
		await runButton.click({ trial: true });
		await reload.click({ trial: true });
	}
	await page.setViewportSize({ width: 1600, height: 1000 });
	expect((await reload.boundingBox())?.y).toBe((await runButton.boundingBox())?.y);
	await expect(footer.getByRole("checkbox", { name: "Follow selected block" })).toHaveCount(0);
	const hideEditor = page.getByRole("button", { name: "Hide editor", exact: true });
	await hideEditor.click();
	await expect(panel).toBeHidden();
	await page.getByRole("button", { name: "Show editor", exact: true }).click();
	await expect(panel).toBeVisible();

	const diagramTrigger = page.getByRole("button", { name: /^MERN.*index\.scry$/ });
	await diagramTrigger.click();
	const diagramOption = page
		.getByRole("region", { name: "Switch diagram" })
		.getByRole("button", { name: "MERN Customer Path", exact: true });
	await expect(diagramOption).toBeVisible();
	await diagramOption.click({ trial: true });
	await page.screenshot({ path: test.info().outputPath("diagram-dropdown.png") });
	await diagramTrigger.click();

	const source = panel.locator(".cm-editor");
	const lightBackground = await source.evaluate((el) => getComputedStyle(el).backgroundColor);
	const chrome = await panel.evaluate((el) => getComputedStyle(el).backgroundColor);
	await page.getByRole("button", { name: "Choose diagram theme" }).click();
	await page.getByRole("button", { name: /Scholarly Grimoire/ }).click();
	await expect
		.poll(() => source.evaluate((el) => getComputedStyle(el).backgroundColor))
		.not.toBe(lightBackground);
	await expect(panel).toHaveCSS("background-color", chrome);
	await expect(page.locator(".cm-content")).toContainText("from scryr");
	await expect(runButton).toBeVisible();
	await page.screenshot({ path: test.info().outputPath("console-dark.png") });
});
