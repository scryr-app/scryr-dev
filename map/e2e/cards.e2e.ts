import { test, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
let server: Server;
let base: string;
const description =
	"Deployment requires coordinated releases and careful monitoring across regions. ".repeat(70);
const infoCard = { __typename: "InfoCard", type: "INFO" };
const blocks = ["Orders API", "Payments API"].map((name, index) => ({
	name,
	cards: [infoCard],
	description: index === 0 ? description : "Processes payments and publishes settlement events.",
	version: "2.3.4",
	consumerType: "public_api",
	languages: ["typescript"],
	frameworks: ["react", "express"],
	owners: "Platform engineering",
	metricTools: ["prometheus", "jaeger", "loki"],
	connections: index === 0 ? ["Payments API"] : [],
	docs: [{ siteName: "API guide", httpUrl: "https://example.com/docs" }],
	tags: ["Commerce", "Platform"],
	website: [{ siteName: "Status", httpUrl: "https://example.com/status" }],
	rawJsonString: "{}",
}));

function surface(page: Page, block: string, type = "INFO") {
	return page.locator(`[data-card-id=${JSON.stringify(JSON.stringify([block, type]))}]`);
}

async function settled(card: Locator) {
	await expect
		.poll(
			async () => {
				const box = await card.boundingBox();
				return box !== null && box.width > 20 && box.x > 0 && box.y > 0;
			},
			{ timeout: 15_000 },
		)
		.toBe(true);
	let previous = await card.boundingBox();
	let stableSamples = 0;
	await expect
		.poll(
			async () => {
				const current = await card.boundingBox();
				if (!current || !previous) {
					previous = current;
					return Infinity;
				}
				const distance =
					Math.abs(current.x - previous.x) +
					Math.abs(current.y - previous.y) +
					Math.abs(current.width - previous.width);
				previous = current;
				stableSamples = distance < 0.5 ? stableSamples + 1 : 0;
				return stableSamples;
			},
			{ intervals: [250], timeout: 15_000 },
		)
		.toBeGreaterThanOrEqual(4);
}

async function focus(page: Page, card: Locator) {
	await settled(card);
	await page.getByRole("button", { name: "Enlarge Card", exact: true }).click();
	await settled(card);
	const box = await card.boundingBox();
	if (!box) throw new Error("Card has no projected bounds");
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(card).toHaveAttribute("data-card-focused", "true");
	await settled(card);
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
	const path = testInfo.outputPath(`${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: "image/png" });
}

// This fixture exercises the production build without touching SQLite, a running
// development stack, or any external service. The renderer needs no experimental browser APIs.
test.beforeAll(async () => {
	server = createServer(async (request, response) => {
		try {
			const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
			const file = resolve(dist, pathname === "/" ? "index.html" : `.${pathname}`);
			if (!file.startsWith(dist)) {
				response.writeHead(403).end();
				return;
			}
			const contentTypes: Record<string, string> = {
				".html": "text/html",
				".js": "text/javascript",
				".css": "text/css",
				".svg": "image/svg+xml",
				".woff": "font/woff",
				".woff2": "font/woff2",
				".png": "image/png",
			};
			response.setHeader("Content-Type", contentTypes[extname(file)] ?? "application/octet-stream");
			response.end(await readFile(file));
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("No preview port");
	base = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
	await new Promise<void>((resolve, reject) =>
		server.close((error) => (error ? reject(error) : resolve())),
	);
});

test("compares deployment scenes with a shared dock and keeps the original canvas", async ({
	page,
}) => {
	await page.addInitScript(() => localStorage.setItem("selectedTheme", "SunkenSanctuary"));
	const maps = ["staging", "prod"].map((environment) => ({
		id: `orders@${environment}`,
		key: `orders@${environment}`,
		scryIdentifier: `orders@${environment}`,
		name: "Orders",
		clerkOrgId: "fixture",
		orgSlug: null,
		folderPath: `@${environment}`,
		fileName: "index.scry",
		gitCommitSha: null,
		updatedAt: "",
		isChildDiagram: false,
	}));
	await page.route("**/graphql", async (route) => {
		const { query, variables } = route.request().postDataJSON();
		const data = query.includes("GetScryrMaps")
			? { scryrMaps: maps }
			: query.includes("GetBlocks")
				? {
						blocks: [
							{
								...blocks[0],
								description: `Evidence for ${variables.scryIdentifier}`,
								connections: [],
								cards: [
									infoCard,
									{
										__typename: "HealthCard",
										type: "HEALTH",
										missingCollectors: [],
										checks: [],
										verification: null,
										performance: null,
									},
								],
							},
						],
					}
				: query.includes("EditorSource")
					? {
							manifestDocument: {
								identifier: variables.identifier,
								key: variables.identifier,
								folderPath: "@staging",
								entrypoint: "index.scry",
								files: [{ path: "index.scry", content: "# Comparison fixture" }],
								revision: "fixture",
								writable: false,
								local: false,
							},
						}
					: { health: { status: "ok", databaseOk: true } };
		await route.fulfill({ json: { data } });
	});
	await page.goto(`${base}/?diagram=orders%40staging`);
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	const compare = page.getByRole("button", { name: "Compare environments" });
	const originalCanvas = page.locator("canvas").first();
	await expect(surface(page, "Orders API")).toContainText("Evidence for orders@staging", {
		timeout: 30_000,
	});
	await originalCanvas.evaluate((element) => element.setAttribute("data-original-canvas", ""));
	await compare.click();
	await page.getByRole("button", { name: "Prod", exact: true }).click();

	const top = page.getByRole("region", { name: "Prod environment" });
	const bottom = page.getByRole("region", { name: "Staging environment" });
	await expect(top.getByRole("region", { name: "Info", exact: true })).toContainText(
		"Evidence for orders@prod",
		{
			timeout: 30_000,
		},
	);
	await expect(bottom.getByRole("region", { name: "Info", exact: true })).toContainText(
		"Evidence for orders@staging",
	);
	await expect(bottom.locator("canvas[data-original-canvas]")).toHaveCount(1);
	const viewport = page.viewportSize()!;
	const topBounds = (await top.boundingBox())!;
	const bottomBounds = (await bottom.boundingBox())!;
	expect(topBounds.height).toBeCloseTo(viewport.height / 2, 0);
	expect(bottomBounds.y).toBeCloseTo(topBounds.y + topBounds.height, 0);
	expect(bottomBounds.height).toBeCloseTo(viewport.height / 2, 0);
	for (const pane of [top, bottom]) {
		const canvas = pane.locator("canvas");
		expect((await canvas.boundingBox())?.height).toBe(viewport.height / 2);
		const card = pane.getByRole("region", { name: "Info", exact: true });
		const alpha = await card.evaluate((element) => {
			const context = document.createElement("canvas").getContext("2d")!;
			context.fillStyle = getComputedStyle(element).backgroundColor;
			context.fillRect(0, 0, 1, 1);
			return context.getImageData(0, 0, 1, 1).data[3];
		});
		expect(alpha).toBe(255);
	}

	await page.getByRole("button", { name: "Tests", exact: true }).click();
	for (const pane of [top, bottom]) {
		await expect(pane.getByRole("region", { name: "Tests", exact: true })).toBeVisible();
	}
	await compare.click();
	await page.getByRole("button", { name: "Remove comparison" }).click();
	await expect(top).toHaveCount(0);
	await expect(page.locator("canvas[data-original-canvas]")).toHaveCount(1);
	await expect(page).toHaveURL(/diagram=orders%40staging/);
});

test("all cards use DOM, reflow in focus, compare, scroll, and return without remounting", async ({
	page,
}, testInfo) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("GetBlocks")
			? { blocks }
			: query.includes("GetScryrMaps")
				? { scryrMaps: [] }
				: query.includes("HealthCheck")
					? { health: { status: "ok", databaseOk: true } }
					: { manifestDocument: null };
		await route.fulfill({ json: { data } });
	});
	await page.goto(base);
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	const orders = surface(page, "Orders API");
	const payments = surface(page, "Payments API");
	await expect(page.locator("[data-card-id]")).toHaveCount(2, { timeout: 60_000 });
	await settled(orders);
	await expect(page.locator("canvas[layoutsubtree], canvas[content='drawable']")).toHaveCount(0);
	await expect(page.locator("canvas [data-card-id]")).toHaveCount(0);
	for (const card of await page.locator("[data-card-id]").all()) {
		await expect(card.locator("article > div").first()).toHaveAttribute("inert", "");
		await expect(card).toHaveCSS("pointer-events", "none");
	}
	await expect(orders).toHaveAttribute("data-card-layout-width", "420");
	await orders.evaluate((element) => {
		(window as unknown as { savedCard: Element }).savedCard = element;
	});
	await capture(page, testInfo, "docked-cards");

	// Blending disables pointer events on the canvas itself; navigation must
	// still arrive through its shared scene parent.
	const transform = () =>
		orders.evaluate((element) => {
			const transforms: string[] = [];
			for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
				if (ancestor.style.transform) transforms.push(ancestor.style.transform);
			}
			return transforms.join(" ");
		});
	const beforeOrbit = await transform();
	await page.mouse.move(1450, 750);
	await page.mouse.down();
	await page.mouse.move(1390, 750, { steps: 8 });
	await page.mouse.up();
	await expect.poll(transform).not.toBe(beforeOrbit);
	await settled(orders);

	await focus(page, orders);
	await expect(orders).not.toHaveAttribute("inert", "");
	await expect(orders.getByRole("article", { name: "Service information" })).toBeVisible();
	await expect(orders.getByRole("region", { name: "Related diagrams" })).toHaveCount(0);
	await expect
		.poll(async () => Number(await orders.getAttribute("data-card-layout-width")))
		.toBeGreaterThan(640);
	await expect(
		orders.getByText("Deployment requires coordinated releases", { exact: false }),
	).toContainText(description.trim());
	const showMore = orders.getByRole("button", { name: "Show more", exact: true });
	await expect(showMore).toHaveAttribute("aria-expanded", "false");
	const previewId = await showMore.getAttribute("aria-controls");
	const preview = orders.locator(`[id=${JSON.stringify(previewId)}]`);
	expect(await preview.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
		true,
	);
	await showMore.click();
	await expect(orders.getByRole("button", { name: "Show less" })).toHaveAttribute(
		"aria-expanded",
		"true",
	);
	expect(
		await preview.evaluate((element) => element.scrollHeight <= element.clientHeight + 1),
	).toBe(true);
	const resources = orders.getByRole("navigation", { name: "Service resources" });
	await expect(resources.getByRole("link", { name: "API guide" })).toHaveAttribute(
		"href",
		"https://example.com/docs",
	);
	await expect(resources.getByRole("link", { name: "API guide" })).toHaveAttribute(
		"rel",
		"noopener noreferrer",
	);
	const wideColumns = await orders
		.locator("article > div")
		.first()
		.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
	expect(wideColumns).toBe(2);
	await capture(page, testInfo, "focused-reflow");
	const box = await orders.boundingBox();
	if (!box) throw new Error("Focused card has no bounds");
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 400);
	await expect.poll(() => orders.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
	await capture(page, testInfo, "focused-scrolling");

	await page.getByRole("button", { name: "Add card", exact: true }).click();
	await page.getByRole("button", { name: "Payments API — Info", exact: true }).click();
	await page.getByRole("button", { name: "Close card picker" }).click();
	await expect(payments).toHaveAttribute("data-card-focused", "true");
	await expect(page.getByRole("list", { name: "Focused cards" }).getByRole("listitem")).toHaveCount(
		2,
	);
	const comparisonWidth = Number(await orders.getAttribute("data-card-layout-width"));
	await page.getByRole("button", { name: "Expand Orders API — Info", exact: true }).click();
	await expect(payments).toHaveAttribute("inert", "");
	await expect
		.poll(async () => Number(await orders.getAttribute("data-card-layout-width")))
		.toBeGreaterThan(comparisonWidth);
	await page.getByRole("button", { name: "Back to group", exact: true }).click();
	await expect(payments).not.toHaveAttribute("inert", "");
	await expect(page.getByRole("list", { name: "Focused cards" }).getByRole("listitem")).toHaveCount(
		2,
	);

	await page.setViewportSize({ width: 390, height: 844 });
	await expect
		.poll(async () => Number(await orders.getAttribute("data-card-layout-width")))
		.toBeLessThan(640);
	await expect
		.poll(() =>
			orders
				.locator("article > div")
				.first()
				.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length),
		)
		.toBe(1);
	await settled(orders);
	await settled(payments);
	await capture(page, testInfo, "mobile-comparison");
	await page.setViewportSize({ width: 1600, height: 1000 });
	await orders.getByRole("button", { name: "Close card", exact: true }).click();
	await expect(orders).toHaveAttribute("data-card-focused", "false");
	await expect(payments).toHaveAttribute("data-card-focused", "true");
	await expect(page.getByRole("list", { name: "Focused cards" }).getByRole("listitem")).toHaveCount(
		1,
	);
	await payments.getByRole("button", { name: "Close card", exact: true }).click();
	await expect(page.getByRole("button", { name: "Back to diagram", exact: true })).toHaveCount(0);
	await expect(orders.locator("article > div").first()).toHaveAttribute("inert", "");
	await expect(orders).toHaveAttribute("data-card-layout-width", "420");
	expect(
		await orders.evaluate(
			(element) => (window as unknown as { savedCard: Element }).savedCard === element,
		),
	).toBe(true);
	await settled(orders);
	await expect(preview).toHaveAttribute("data-expanded", "true");
	// The card body and covered card slots cannot steal scene input.
	expect(
		await orders.evaluate((element) => {
			const bounds = element.getBoundingClientRect();
			return (
				document
					.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
					?.closest("[data-card-id]") == null
			);
		}),
	).toBe(true);
	await capture(page, testInfo, "returned-cards");
	expect(errors).toEqual([]);
});

test("security findings open through the map toolbar", async ({ page }) => {
	const raw = '{  "scannerOnly": true }\n';
	const securityBlock = {
		...blocks[0],
		tags: [],
		connections: [],
		cards: [
			infoCard,
			{
				__typename: "VulnerabilitiesCard",
				type: "VULNERABILITIES",
				reports: [
					{
						source: "trivy",
						name: "orders-security",
						result: {
							rawReportId: "demo-id",
							commitSha: "a".repeat(40),
							observedAt: "2026-11-04T12:00:00Z",
							reportUrl: null,
							target: "package-lock.json",
							imageDigest: null,
							findings: Array.from({ length: 30 }, (_, index) => ({
								id: `CVE-2000-${String(index + 1).padStart(4, "0")}`,
								target: "package-lock.json",
								packageName: "example-dependency",
								installedVersion: "1.0.0",
								fixedVersion: "1.0.1",
								severity: "HIGH",
							})),
						},
					},
				],
			},
		],
	};
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("ExportSecurityReport")
			? { rawSecurityReport: raw }
			: query.includes("GetBlocks")
				? { blocks: [securityBlock] }
				: query.includes("GetScryrMaps")
					? { scryrMaps: [] }
					: query.includes("HealthCheck")
						? { health: { status: "ok", databaseOk: true } }
						: { manifestDocument: null };
		await route.fulfill({ json: { data } });
	});
	await page.goto(base);
	await expect(page.locator("[data-card-id]")).toHaveCount(2, { timeout: 60_000 });
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	await page.getByRole("button", { name: "Vulnerabilities", exact: true }).click();
	const card = surface(page, "Orders API", "VULNERABILITIES");
	await settled(card);
	const matrix = card.getByRole("table", { name: "Findings by target and severity" });
	const summary = card.getByRole("region", { name: "Severity summary" });
	const checkSummary = async () => {
		await expect(summary).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		const headersFit = await matrix
			.getByRole("columnheader")
			.evaluateAll((headers) =>
				headers.every(
					(header) =>
						getComputedStyle(header).whiteSpace === "nowrap" &&
						header.scrollWidth <= header.clientWidth,
				),
			);
		expect(headersFit).toBe(true);
		const dimensions = await matrix
			.locator("tbody td")
			.evaluateAll((cells) => cells.map((cell) => [cell.clientWidth, cell.clientHeight]));
		expect(dimensions.length).toBeGreaterThan(0);
		for (const [width, height] of dimensions) {
			expect(Math.abs(width - height)).toBeLessThanOrEqual(1);
		}
		const margins = await matrix.evaluate((el) => {
			const style = getComputedStyle(el);
			return [
				parseFloat(style.marginLeft),
				Math.max(0, (el.parentElement!.clientWidth - el.clientWidth) / 2),
			];
		});
		await expect(matrix.getByRole("rowheader").first()).toHaveCSS("white-space", "nowrap");
		expect(Math.abs(margins[0] - margins[1])).toBeLessThan(1);
	};
	await checkSummary();
	const matrixWidth = await matrix.evaluate((el) => el.clientWidth);
	const toggle = card.getByText("Individual findings (30)");
	await expect(card.getByRole("table", { name: "Vulnerabilities" })).toBeHidden();
	const downloading = page.waitForEvent("download");
	await card.getByRole("button", { name: "Download raw report for orders-security" }).click();
	const download = await downloading;
	expect(download.suggestedFilename()).toBe("orders-security.json");
	expect(await readFile(await download.path(), "utf8")).toBe(raw);
	await expect(card.getByRole("table", { name: "Vulnerabilities" })).toBeHidden();
	await toggle.click();
	await card.hover();
	await page.mouse.wheel(0, 500);
	await expect.poll(() => card.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
	await card.evaluate((element) => {
		element.scrollTop = 0;
	});
	await focus(page, card);
	await expect(card.getByRole("article", { name: "Vulnerabilities" })).toBeVisible();

	await expect(card.getByText("CVE-2000-0001", { exact: true })).toBeVisible();
	expect(await matrix.evaluate((el) => el.clientWidth)).toBeGreaterThan(matrixWidth);
	await checkSummary();
	const target = matrix.getByRole("rowheader").getByRole("button");
	await target.hover();
	await expect(page.getByRole("tooltip")).toHaveText("orders-security · 30 findings");
	const count = matrix.getByRole("button", { name: "package-lock.json, high, 30" });
	await count.hover();
	await expect(page.getByRole("tooltip")).toHaveText("orders-security · 30 findings");
	const focusedCell = matrix.locator("tbody td").first();
	expect(await focusedCell.evaluate((cell) => cell.clientWidth)).toBe(58);
	const originalWidth = await card.evaluate((el) => {
		const previous = el.style.width;
		el.style.width = "480px";
		return previous;
	});
	await checkSummary();
	expect(
		Math.abs((await focusedCell.evaluate((cell) => cell.clientWidth)) - 50),
	).toBeLessThanOrEqual(1);
	await card.evaluate((el, previous) => {
		el.style.width = previous;
	}, originalWidth);
	const last = card.getByRole("row").filter({ hasText: "CVE-2000-0030" });
	await last.getByText("1.0.1", { exact: true }).hover();
	const copy = last.getByRole("button", { name: "Copy 1.0.1" });
	await expect(copy).toHaveCSS("opacity", "1");
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await copy.click();
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("1.0.1");
});

test("Tests groups JUnit reports and reveals evidence details in focus", async ({ page }) => {
	const commit = "a".repeat(40);
	const junitCard = (name: string, total: number, hasFailure = false) => ({
		__typename: "HealthCard",
		type: "HEALTH",
		missingCollectors: [],
		checks: [],
		performance: null,
		verification: {
			name,
			connection: null,
			result: {
				commitSha: commit,
				observedAt: "2026-11-04T12:00:00Z",
				reportUrl: "https://example.com/runs/41",
				passing: total - Number(hasFailure),
				failing: Number(hasFailure),
				errors: 0,
				skipped: 0,
				cases: Array.from({ length: total }, (_, index) =>
					hasFailure && index === 0
						? {
								name: "Place order",
								suite: "Checkout",
								sourcePath: "web/e2e/checkout.spec.ts",
								status: "failed",
								durationSeconds: 1.2,
							}
						: {
								name: `Calculate total ${index + 1}`,
								suite: "Cart",
								sourcePath: "web/tests/cart.test.ts",
								status: "passed",
								durationSeconds: 0.02,
							},
				),
			},
		},
	});
	const junitReports = [
		junitCard("Unit tests", 40),
		...Array.from({ length: 12 }, (_, index) => junitCard(`Integration ${index + 1}`, 1)),
		junitCard("Browser journeys", 10, true),
	];
	const healthBlock = {
		...blocks[0],
		tags: [],
		connections: [],
		cards: [
			infoCard,
			...junitReports,
			{
				__typename: "HealthCard",
				type: "HEALTH",
				missingCollectors: [],
				checks: [],
				verification: null,
				performance: {
					name: "orders-performance",
					scenario: "Place an order",
					environment: "staging",
					result: {
						commitSha: commit,
						observedAt: "2026-11-04T12:00:00Z",
						reportUrl: "https://example.com/runs/42",
						requestsPerSecond: 20,
						p95Ms: 680,
						p95LimitMs: 400,
						errorRate: 0.002,
						errorRateLimit: 0.01,
					},
				},
			},
		],
	};
	const paymentsBlock = {
		...blocks[1],
		tags: [],
		cards: [infoCard, junitCard("Payment tests", 120), junitCard("Payment integration", 5)],
	};
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("GetBlocks")
			? { blocks: [healthBlock, paymentsBlock] }
			: query.includes("GetScryrMaps")
				? {
						scryrMaps: [
							{
								id: "orders",
								key: "orders",
								name: "Orders",
								folderPath: ".",
								fileName: "index.scry",
								scryIdentifier: "orders",
								gitCommitSha: commit,
							},
						],
					}
				: query.includes("HealthCheck")
					? { health: { status: "ok", databaseOk: true } }
					: {
							manifestDocument: {
								identifier: "orders",
								key: "orders",
								folderPath: ".",
								entrypoint: "index.scry",
								files: [{ path: "index.scry", content: "" }],
								revision: "one",
								writable: false,
								local: false,
							},
						};
		await route.fulfill({ json: { data } });
	});
	await page.goto(base);
	await expect(page.locator("[data-card-id]")).toHaveCount(4, { timeout: 60_000 });
	await page.getByRole("button", { name: "Hide terminal file" }).click();

	const card = surface(page, "Orders API", "HEALTH");
	await page.getByRole("button", { name: "Tests", exact: true }).click();
	await settled(card);
	await expect(card).toHaveAttribute("data-card-focused", "false");
	await expect(card.getByRole("article", { name: "Tests" })).toBeVisible();
	const totals = card.getByLabel("Total test outcomes");
	await expect(totals.getByRole("definition")).toHaveText(["61", "1"]);
	for (const count of await totals.getByRole("definition").all()) {
		await expect(count.locator("..")).toHaveCSS("align-items", "center");
	}
	const chart = card.getByRole("figure", { name: "JUnit Test Summaries" });
	const paymentsChart = surface(page, "Payments API", "HEALTH").getByRole("figure", {
		name: "JUnit Test Summaries",
	});
	await expect(chart.getByText(/1 block =/)).toHaveCount(0);
	await expect(paymentsChart.getByText(/1 block =/)).toHaveCount(0);
	await expect(chart.getByText("40 passed · 0 failed", { exact: true })).toBeVisible();
	await expect(chart.getByText("9 passed · 1 failed", { exact: true })).toBeAttached();
	const unitBar = chart.getByRole("img", { name: "40 passed, 0 failed, 0 errors, 0 skipped" });
	const browserBar = chart.getByRole("img", { name: "9 passed, 1 failed, 0 errors, 0 skipped" });
	const paymentBar = paymentsChart.getByRole("img", {
		name: "120 passed, 0 failed, 0 errors, 0 skipped",
	});
	await expect(unitBar).toBeInViewport();
	await expect(browserBar).not.toBeInViewport();
	const getBarWidth = (bar: Locator) =>
		bar.evaluate((element) => Number.parseFloat(getComputedStyle(element).width));
	expect((await getBarWidth(unitBar)) / (await getBarWidth(browserBar))).toBeCloseTo(4, 1);
	expect((await getBarWidth(paymentBar)) / (await getBarWidth(unitBar))).toBeCloseTo(3, 1);
	await expect(unitBar).toHaveCSS("mask-image", /repeating-linear-gradient/);
	await unitBar.hover();
	await expect(chart.getByRole("tooltip")).toHaveText(/^40$/);

	const box = await card.boundingBox();
	if (!box) throw new Error("Tests card has no projected bounds");
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 1600);
	await expect.poll(() => card.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
	await expect(browserBar).toBeInViewport();
	await expect(card).toHaveAttribute("data-card-focused", "false");
	await expect(
		card.getByRole("button", { name: "Copy web/e2e/checkout.spec.ts", exact: true }).first(),
	).toBeHidden();
	await expect(card.getByText("20 requests/sec")).toBeHidden();

	await focus(page, card);
	await expect(card.getByRole("heading", { name: "Unit tests JUnit", exact: true })).toBeVisible();
	const browser = card.getByRole("region", { name: "Browser journeys JUnit" });
	await expect(
		browser.getByRole("button", { name: "Copy web/e2e/checkout.spec.ts", exact: true }).first(),
	).toBeVisible();
	await expect(browser.getByRole("link", { name: "Open run" })).toHaveCount(0);
	const failure = browser
		.locator("details")
		.filter({ has: page.locator("summary").filter({ hasText: "Place order" }) })
		.first();
	const disclosure = failure.locator("summary");
	await expect(disclosure.getByText("+", { exact: true })).toBeVisible();
	await disclosure.press("Enter");
	await expect(disclosure.getByText("−", { exact: true })).toBeVisible();
	await expect(failure.getByText("No result output was recorded for this test.")).toBeVisible();
	await disclosure.press("Enter");
	await expect(disclosure.getByText("+", { exact: true })).toBeVisible();
	const performance = card.getByRole("region", { name: "Performance" });
	await expect(performance.getByRole("status")).toHaveText("Failed");
	await expect(performance.getByText("20 requests/sec")).toBeVisible();

	await page.getByRole("button", { name: "Back to diagram", exact: true }).click();
	await expect(card).toHaveAttribute("data-card-focused", "false");
	await expect(browser).toBeHidden();
	await expect(performance).toBeHidden();
	await page.getByRole("button", { name: "Info", exact: true }).click();
	await focus(page, surface(page, "Orders API"));
	await page.getByRole("button", { name: "Add card", exact: true }).click();
	await expect(page.getByRole("button", { name: "Orders API — Tests" })).toHaveCount(1);
	await page.getByRole("button", { name: "Orders API — Tests", exact: true }).click();
	await page.getByRole("button", { name: "Close card picker" }).click();
	await expect(card).toHaveAttribute("data-card-focused", "true");
	await expect(browser).toBeVisible();
});

test("connects each variable to its sources and skips retired cards from older diagrams", async ({
	page,
}) => {
	const secretBlocks = [
		{
			...blocks[0],
			cards: [
				{
					__typename: "SecretsCard",
					type: "SECRETS",
					settings: {
						secretNames: ["ORDERS_API_TOKEN"],
						uncollectedLayers: [],
						variables: [
							{
								name: "PORT",
								environment: "production",
								sources: [
									{
										layer: "docker",
										sourceName: "PORT",
										value: "8080",
										observedAt: "2026-12-01T09:00:00Z",
									},
									{
										layer: "helm",
										sourceName: "HTTP_PORT",
										value: "9090",
										observedAt: "2026-12-01T09:00:00Z",
									},
								],
							},
						],
					},
				},
			],
		},
		{
			...blocks[1],
			cards: [{ __typename: "DeploymentsCard" }, { __typename: "ArtifactsCard" }],
		},
	];
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("GetBlocks")
			? { blocks: secretBlocks }
			: query.includes("GetScryrMaps")
				? { scryrMaps: [] }
				: query.includes("HealthCheck")
					? { health: { status: "ok", databaseOk: true } }
					: { manifestDocument: null };
		await route.fulfill({ json: { data } });
	});
	await page.goto(base);
	await expect(page.locator("[data-card-id]")).toHaveCount(1, { timeout: 60_000 });
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	await page.getByRole("button", { name: "Setting", exact: true }).click();
	const card = surface(page, "Orders API", "SECRETS");
	await focus(page, card);
	await expect(card.getByRole("article", { name: "Setting" })).toBeVisible();
	await expect(card.getByText("ORDERS_API_TOKEN")).toBeVisible();
	const sources = card.getByRole("list", { name: "Sources setting PORT in production" });
	await expect(sources.getByRole("listitem").filter({ hasText: "docker" })).toContainText("8080");
	await expect(sources.getByRole("listitem").filter({ hasText: "helm" })).toContainText("9090");
	await expect(card.getByRole("region", { name: "Deployments" })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Deployments", exact: true })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Artifacts", exact: true })).toHaveCount(0);
	await expect(surface(page, "Payments API", "ARTIFACTS")).toHaveCount(0);
	await expect(surface(page, "Payments API", "DEPLOYMENTS")).toHaveCount(0);
	await page.getByRole("button", { name: "Add card", exact: true }).click();
	await expect(
		page.getByRole("button", { name: /Payments API — (Artifacts|Deployments)/ }),
	).toHaveCount(0);
});

test("Runtime controls work directly on the docked card", async ({ page }) => {
	const service = {
		id: "orders-api",
		name: "Orders API",
		start: ["mise", "run", "orders"],
		health: "http://127.0.0.1:8100/ready",
		servicePort: 8000,
	};
	let status = {
		id: service.id,
		name: service.name,
		state: "Ready",
		detail: "HTTP 200",
		canRestart: true,
		canStop: true,
		checkedAt: "2026-01-01T10:00:00Z",
		logs: "Orders listening on port 8100",
	};
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("GetBlocks")
			? {
					blocks: [
						{
							...blocks[0],
							cards: [
								infoCard,
								{
									__typename: "RuntimeCard",
									type: "RUNTIME",
									serviceIds: [service.id],
									services: [service],
								},
							],
						},
					],
				}
			: query.includes("GetScryrMaps")
				? { scryrMaps: [] }
				: { health: { status: "ok", databaseOk: true } };
		await route.fulfill({ json: { data } });
	});
	const headers = {
		"access-control-allow-origin": base,
		"access-control-allow-methods": "POST",
		"access-control-allow-headers": "Content-Type",
	};
	await page.route("http://127.0.0.1:4300/api/services?ids=orders-api", (route) =>
		route.fulfill({ headers, json: [status] }),
	);
	await page.route("http://127.0.0.1:4300/api/action", async (route) => {
		if (route.request().method() === "OPTIONS") {
			await route.fulfill({ headers, status: 204 });
			return;
		}
		expect(route.request().postDataJSON()).toEqual({ id: service.id, action: "check" });
		status =
			status.state === "Ready"
				? { ...status, state: "Unhealthy", detail: "HTTP 503", checkedAt: "2026-01-01T10:01:00Z" }
				: {
						...status,
						state: "Failed",
						detail: "Process exited",
						canRestart: false,
						canStop: false,
						checkedAt: "2026-01-01T10:02:00Z",
					};
		await route.fulfill({ headers, json: status });
	});

	await page.goto(base);
	const card = surface(page, "Orders API", "RUNTIME");
	await expect(card).toBeAttached({ timeout: 30000 });
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	const runtime = page.getByRole("button", { name: "Runtime", exact: true });
	await expect(runtime.locator("svg.lucide-power")).toHaveCount(1);
	await runtime.click();
	await expect(card).toHaveAttribute("data-card-focused", "false");
	await expect(card.getByText("mise run orders")).toBeVisible();
	await expect(card.getByText("8000 → 8100")).toBeVisible();
	await expect(card.getByText("http://127.0.0.1:8100")).toBeVisible();
	await expect(card.locator("h2")).toHaveText("Runtime");
	const servicePanel = card.getByRole("region", { name: "Orders API" });
	const statusRow = servicePanel.locator("h3 + p");
	const statusBadge = statusRow.locator("strong");
	await expect(statusBadge).toHaveText("Ready");
	await expect(statusBadge).toHaveAttribute("data-tone", "success");
	await expect(statusRow.getByText(/Probed at/)).toHaveCSS("text-align", "end");
	const statusAlignment = await statusRow.evaluate((row: HTMLParagraphElement) => {
		const [state, timestamp] = Array.from(row.children) as HTMLElement[];
		return {
			stateInset: state.offsetLeft - row.offsetLeft,
			timestampInset:
				row.offsetLeft + row.offsetWidth - timestamp.offsetLeft - timestamp.offsetWidth,
		};
	});
	expect(Math.abs(statusAlignment.stateInset)).toBeLessThanOrEqual(1);
	expect(Math.abs(statusAlignment.timestampInset)).toBeLessThanOrEqual(1);
	await expect(statusRow.locator("time")).toHaveAttribute("datetime", "2026-01-01T10:00:00Z");
	await expect(card.getByRole("region", { name: "Logs" })).toContainText(
		"Orders listening on port 8100",
	);
	const check = servicePanel.getByRole("button", { name: "Probe Orders API" });
	const stop = servicePanel.getByRole("button", { name: "Stop Orders API" });
	await expect(stop).toBeEnabled();
	await expect(check.locator("svg")).toHaveCount(1);
	const checkInset = await check.evaluate((button: HTMLButtonElement) => {
		const row = button.parentElement;
		if (!row) throw new Error("Missing Runtime action row");
		return row.offsetLeft + row.offsetWidth - button.offsetLeft - button.offsetWidth;
	});
	expect(Math.abs(checkInset)).toBeLessThanOrEqual(1);
	const cardColor = (token: string) =>
		card.evaluate((element, property) => {
			const value = document.createElement("span");
			value.style.color = getComputedStyle(element).getPropertyValue(property);
			return value.style.color;
		}, token);
	const forestAction = await cardColor("--card-action");
	await expect(check).toHaveCSS("background-color", forestAction);
	await expect(statusBadge).toHaveCSS("background-color", await cardColor("--card-status-success"));
	await check.click({ timeout: 30000 });
	await expect(statusBadge).toHaveText("Unhealthy");
	await expect(statusBadge).toHaveAttribute("data-tone", "alert");
	await expect(statusBadge).toHaveCSS("background-color", await cardColor("--card-status-alert"));
	await expect(statusRow).toContainText("HTTP 503");
	await expect(statusRow.locator("time")).toHaveAttribute("datetime", "2026-01-01T10:01:00Z");
	await expect(card.locator("iframe")).toHaveCount(0);

	await check.click({ timeout: 30000 });
	await expect(statusBadge).toHaveText("Failed");
	await expect(stop).toBeDisabled();
	await expect(statusBadge).toHaveAttribute("data-tone", "critical");
	await expect(statusBadge).toHaveCSS(
		"background-color",
		await cardColor("--card-status-critical"),
	);

	await page.getByRole("button", { name: "Choose diagram theme" }).click();
	await page.getByRole("button", { name: /Celestial Observatory/ }).click();
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem("selectedTheme")))
		.toBe("CelestialObservatory");
	// Changing themes remounts the map and its card surfaces.
	await expect(check).toHaveCSS("background-color", "rgb(236, 205, 132)", {
		timeout: 30_000,
	});
	await expect(statusBadge).toHaveCSS(
		"background-color",
		await cardColor("--card-status-critical"),
	);
	await card.locator("h2 button").click({ timeout: 30_000 });
	await expect(card).toHaveAttribute("data-card-focused", "true");
	const title = card.getByRole("heading", { name: "Orders API · Runtime" });
	await expect(title).toBeVisible();
	await expect(title.locator("svg.lucide-power")).toHaveCount(1);
});

test("connection hover shows typed Markdown and tracks collector activity", async ({ page }) => {
	let collecting = false;
	const shaderErrors: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error" && message.text().includes("Shader Error"))
			shaderErrors.push(message.text());
	});
	await page.setViewportSize({ width: 1000, height: 650 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("GetBlocks")
			? {
					blocks: [
						{
							...blocks[0],
							manifestId: "orders-api",
							connectionDetails: [
								{
									target: "Payments API",
									kind: "PULLS_FROM",
									description: "Reads **settlement reports**.",
								},
							],
						},
						blocks[1],
					],
				}
			: query.includes("GetActiveCollectorManifestIds")
				? { activeCollectorManifestIds: collecting ? ["orders-api"] : [] }
				: query.includes("GetScryrMaps")
					? { scryrMaps: [] }
					: { health: { status: "ok", databaseOk: true } };
		await route.fulfill({ json: { data } });
	});
	await page.goto(base);
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	await expect(page.locator("[data-card-id]")).toHaveCount(2, { timeout: 60_000 });
	await expect
		.poll(async () => (await surface(page, "Orders API").boundingBox())?.width ?? 0, {
			timeout: 45_000,
		})
		.toBeGreaterThan(20);

	const canvas = await page.locator("canvas").first().boundingBox();
	if (!canvas) throw new Error("Map canvas has no projected bounds");
	const tooltip = page.getByRole("tooltip");
	// The two equal-height blocks have a centered route. Scan along its projected
	// midpoint to account for the route height and the selected camera angle.
	const x = canvas.x + canvas.width / 2;
	const y = canvas.y + canvas.height * 0.6;
	let edgeY = y - 44;
	for (; edgeY <= y + 80; edgeY += 4) {
		await page.mouse.move(x, edgeY);
		if (await tooltip.isVisible()) break;
	}
	await expect(tooltip).toContainText("Orders API pulls from Payments API");
	await expect(tooltip.locator("strong").getByText("settlement reports")).toBeVisible();
	await expect(tooltip.getByText("Collector running")).toHaveCount(0);
	const firstAnchor = await tooltip.boundingBox();
	if (!firstAnchor) throw new Error("Connection tooltip has no position");
	let movedWithPointer = false;
	for (const [dx, dy] of [
		[5, 0],
		[0, 5],
		[-5, 0],
		[0, -5],
	]) {
		await page.mouse.move(x + dx, edgeY + dy);
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
		);
		const anchor = await tooltip.boundingBox({ timeout: 750 }).catch(() => null);
		if (anchor && Math.hypot(anchor.x - firstAnchor.x, anchor.y - firstAnchor.y) > 1) {
			movedWithPointer = true;
			break;
		}
	}
	expect(movedWithPointer).toBe(true);
	await page.mouse.move(canvas.x + 5, canvas.y + 5);
	await expect(tooltip).toHaveCount(0, { timeout: 500 });
	await page.mouse.move(x, edgeY);

	collecting = true;
	await expect(tooltip.getByText("Collector running")).toBeVisible();
	collecting = false;
	await expect(tooltip.getByText("Collector running")).toHaveCount(0);
	const ordersCard = surface(page, "Orders API");
	await focus(page, ordersCard);
	await page.mouse.move(canvas.x + 5, canvas.y + 5);
	await expect(tooltip).toHaveCount(0);
	const actualOverlap = await page.evaluate(
		({ x, y }) =>
			document
				.elementFromPoint(x, y)
				?.closest("[data-card-focused]")
				?.getAttribute("data-card-focused"),
		{ x, y: edgeY },
	);
	expect(actualOverlap).toBe("true");
	await page.mouse.move(x, edgeY);
	await expect(tooltip).toContainText("Orders API pulls from Payments API");

	await page.mouse.move(canvas.x + 5, canvas.y + 5);
	await expect(tooltip).toHaveCount(0);
	// An overlay outside the canvas subtree can also stop pointer events.
	const cardCoversLine = await page
		.locator("canvas")
		.first()
		.evaluate(
			(_surface, point) => {
				const card = document.createElement("div");
				card.style.cssText = `position:fixed;left:${point.x - 18}px;top:${point.y - 18}px;width:36px;height:36px;z-index:1000002`;
				card.addEventListener("pointermove", (event) => event.stopPropagation());
				document.body.append(card);
				return document.elementFromPoint(point.x, point.y) === card;
			},
			{ x, y: edgeY },
		);
	expect(cardCoversLine).toBe(true);
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.mouse.move(x, edgeY);
	await expect(tooltip).toContainText("Orders API pulls from Payments API");
	await page.evaluate(
		({ x, y }) => {
			document.elementFromPoint(x, y)?.setAttribute("data-connection-hover-ignore", "");
		},
		{ x, y: edgeY },
	);
	await page.mouse.move(x + 1, edgeY);
	await expect(tooltip).toHaveCount(0);
	await page.evaluate(
		() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
	);
	expect(shaderErrors).toEqual([]);
});

test("docked and focused metric charts share a time cursor", async ({ page }) => {
	const windowEnd = Math.floor(Date.now() / 1000);
	const windowStart = windowEnd - 60;
	const metric = (name: string, unit: string, values: number[]) => ({
		name,
		unit,
		status: "AVAILABLE",
		points: values.map((value, index) => ({ timestamp: windowStart + index * 30, value })),
	});
	const metrics = {
		__typename: "MetricsCard",
		type: "METRICS",
		performance: null,
		reports: [
			{
				name: "Requests",
				environment: "local",
				windowSeconds: 60,
				stepSeconds: 30,
				observation: {
					observedAt: new Date(windowEnd * 1000).toISOString(),
					runId: "observed-window",
					windowStart,
					windowEnd,
					series: [
						metric("Latency", "ms", [10, 25, 30]),
						metric("Request rate", "{request}/s", [2, 4, 8]),
						metric("CPU", "%", [20, 35, 41]),
						metric("Queue depth", "{request}", [7, 1, 2]),
						metric("Errors", "%", [1, 2, 0]),
					],
				},
			},
		],
	};
	await page.route("**/graphql", async (route) => {
		const query = route.request().postDataJSON().query as string;
		const data = query.includes("GetBlocks")
			? { blocks: [{ ...blocks[0], cards: [metrics], connections: [] }] }
			: query.includes("GetScryrMaps")
				? { scryrMaps: [] }
				: { health: { status: "ok", databaseOk: true } };
		await route.fulfill({ json: { data } });
	});
	await page.goto(base);
	await page.getByRole("button", { name: "Hide terminal file" }).click();
	const card = surface(page, "Orders API", "METRICS");
	await page.getByRole("button", { name: "Metrics", exact: true }).click();
	await expect(card).toBeVisible({ timeout: 60_000 });
	const latency = card.getByRole("img", { name: /Latency trend/ });
	const rate = card.getByRole("img", { name: /Request rate trend/ });
	await settled(card);
	await expect(card).toHaveAttribute("data-card-focused", "false");
	await latency.hover();
	await expect(latency.locator("line")).toHaveCount(1);
	await expect(rate.locator("line")).toHaveCount(1);
	await expect(latency.locator("rect")).toHaveCSS("fill", "none");
	await expect(latency).toHaveCSS("box-shadow", "none");
	await card
		.getByRole("heading", { level: 2 })
		.getByRole("button", { name: "Enlarge card" })
		.click();
	await expect(card).toHaveAttribute("data-card-focused", "true");
	await settled(card);
	await expect(card.getByLabel("Time axis")).toHaveCount(5);
	const charts = card.getByRole("img", { name: /trend over the displayed window/ });
	const rows = () =>
		charts.evaluateAll((elements) => {
			const tiles = elements.map((element) => element.closest("li")!);
			const grid = tiles[0].parentElement!;
			const gap = Number.parseFloat(getComputedStyle(grid).columnGap);
			const rowsByTop = new Map<number, { width: number; count: number }>();
			for (const tile of tiles) {
				const row = rowsByTop.get(tile.offsetTop);
				rowsByTop.set(tile.offsetTop, {
					width: tile.offsetWidth + (row?.width ?? 0),
					count: (row?.count ?? 0) + 1,
				});
			}
			const rows = Array.from(rowsByTop.values());
			return {
				rowCount: rows.length,
				fillsWidth: rows.every(
					({ width, count }) => Math.abs(width + (count - 1) * gap - grid.clientWidth) < 3,
				),
			};
		});
	const wide = await rows();
	expect(wide.rowCount).toBeGreaterThan(1);
	expect(wide.rowCount).toBeLessThan(5);
	expect(wide.fillsWidth).toBe(true);
	const latencyBox = await latency.boundingBox();
	const rateBox = await rate.boundingBox();
	if (!latencyBox || !rateBox) throw new Error("Metric chart bounds are missing");
	expect(rateBox.x).toBeGreaterThan(latencyBox.x + latencyBox.width);
	await latency.hover();
	await expect(latency.locator("line")).toHaveAttribute("x1", "60");
	await expect(rate.locator("line")).toHaveAttribute("x1", "60");
	await expect(card.getByText("25 ms", { exact: true })).toBeVisible();
	await expect(card.getByText("4 requests/s", { exact: true })).toBeVisible();
	await expect(card.getByText("1 request", { exact: true })).toBeVisible();
	await latency.click();
	await page.getByRole("button", { name: "Back to diagram", exact: true }).hover();
	await expect(rate.locator("line")).toHaveAttribute("x1", "60");
	await page.setViewportSize({ width: 390, height: 844 });
	await settled(card);
	await expect.poll(rows).toEqual({ rowCount: 5, fillsWidth: true });
	await expect(rate.locator("line")).toHaveAttribute("x1", "60");
	await expect(card.getByText("4 requests/s", { exact: true })).toHaveCSS("white-space", "nowrap");
	await card.getByRole("button", { name: "Clear selection" }).click();
	await expect(rate.locator("line")).toHaveCount(0);
});

test("shows child components in a docked card and opens their diagram", async ({ page }) => {
	const diagrams = [
		{ id: "catalog_detail", name: "Catalog Internals", isChildDiagram: true },
		{ id: "orders_detail", name: "Orders Internals", isChildDiagram: true },
		{ id: "orders_overview", name: "Orders Overview", isChildDiagram: false },
	].map((diagram) => ({
		...diagram,
		key: diagram.id,
		scryIdentifier: diagram.id,
		theme: "IndustrialForest",
		clerkOrgId: "fixture",
		orgSlug: null,
		folderPath: "fixtures",
		fileName: "index.scry",
		gitCommitSha: null,
		updatedAt: "",
	}));
	const requestedChildren = new Map<string, number>();
	let releaseChild!: () => void;
	const childData = new Promise<void>((resolve) => {
		releaseChild = resolve;
	});
	await page.route("**/graphql", async (route) => {
		const { operationName, variables } = route.request().postDataJSON();
		if (
			operationName === "GetBlocks" &&
			diagrams.some((d) => d.isChildDiagram && d.id === variables?.scryIdentifier)
		) {
			const id = variables.scryIdentifier;
			requestedChildren.set(id, (requestedChildren.get(id) ?? 0) + 1);
		}
		if (operationName === "GetBlocks" && variables?.scryIdentifier === "orders_detail") {
			await childData;
		}
		const responses: Record<string, unknown> = {
			GetScryrMaps: { scryrMaps: diagrams },
			GetChildDiagramBlocks: {
				blocks:
					variables?.scryIdentifier === "catalog_detail"
						? [{ name: "Catalog Reader", connections: [] }]
						: [
								{
									name: "Order Worker",
									icon: null,
									consumerType: null,
									connections: ["Order Store"],
								},
								{ name: "Order Store", icon: null, consumerType: "database", connections: [] },
							],
			},
			GetBlocks: {
				blocks:
					variables?.scryIdentifier === "orders_detail"
						? [
								{ ...blocks[1], name: "Order Worker", connections: ["Order Store"] },
								{ ...blocks[1], name: "Order Store", connections: [] },
							]
						: variables?.scryIdentifier === "catalog_detail"
							? [{ ...blocks[1], name: "Catalog Reader", connections: [] }]
							: [
									{
										...blocks[0],
										connections: [],
										connectionDetails: [
											{ target: "catalog_detail", kind: "CONTAINS_DIAGRAM", description: null },
											{ target: "orders_detail", kind: "CONTAINS_DIAGRAM", description: null },
										],
									},
								],
			},
			HealthCheck: { health: { status: "ok", databaseOk: true } },
			GetManifestDocument: { manifestDocument: null },
		};
		await route.fulfill({ json: { data: responses[operationName] } });
	});

	await page.goto(base);
	await page.getByRole("button", { name: "Hide diagram editor", exact: true }).click();
	const picker = page.getByRole("button", { name: /Orders Overview.*index.scry/ });
	await picker.click();
	const options = page.getByRole("region", { name: "Switch diagram" });
	await expect(options.getByRole("button", { name: "Orders Overview" })).toBeVisible();
	await expect(options.getByRole("button", { name: "Orders Internals" })).toHaveCount(0);
	await picker.click();
	const info = surface(page, "Orders API");
	await settled(info);
	await expect(info).toHaveAttribute("aria-hidden", "false");
	await page.getByRole("button", { name: "Child Diagrams", exact: true }).click();
	const card = surface(page, "Orders API", "CHILD_DIAGRAMS");
	await expect(card).toBeVisible({ timeout: 60_000 });
	await settled(card);
	await expect(card.getByRole("heading", { name: "Orders Internals" })).toBeVisible();
	await expect(card.getByRole("heading", { name: "Catalog Internals" })).toBeVisible();
	await expect(card.getByRole("list")).toHaveCount(0);
	await expect(
		card.getByRole("img", { name: "Preview of Catalog Internals" }).locator("rect"),
	).toHaveCount(1);
	const preview = card.getByRole("img", { name: "Preview of Orders Internals" });
	await expect(
		preview.locator("foreignObject").getByText("Order Worker", { exact: true }),
	).toBeVisible();
	await expect(preview.locator("rect")).toHaveCount(2);
	await expect(preview.locator("polyline[marker-end]")).toHaveCount(1);
	await expect
		.poll(() => [...requestedChildren.keys()].sort())
		.toEqual(["catalog_detail", "orders_detail"]);
	const palette = await preview.evaluate((svg) => {
		const css = getComputedStyle(svg);
		const probe = document.createElement("span");
		svg.parentElement!.appendChild(probe);
		const colors = ["--block-fill-1", "--block-fill-2", "--scene-connection"].map((token) => {
			probe.style.color = css.getPropertyValue(token);
			return getComputedStyle(probe).color;
		});
		probe.remove();
		return colors;
	});
	await expect(preview.locator("rect").nth(0)).toHaveCSS("fill", palette[0]);
	await expect(preview.locator("rect").nth(1)).toHaveCSS("fill", palette[1]);
	await expect(preview.locator("polyline")).toHaveCSS("stroke", palette[2]);
	await focus(page, card);
	const originalCanvas = await page.locator("canvas").first().elementHandle();
	const documentIdentity = await page.evaluate(() => {
		document.documentElement.dataset.navigationIdentity = "child-transition";
		return performance.timeOrigin;
	});
	const enteredAt = Date.now();
	await preview.locator("foreignObject").getByText("Order Worker", { exact: true }).click();
	await expect(
		card.getByRole("button", { name: "Enter the Diagram: Orders Internals" }),
	).toBeDisabled();
	await expect(
		card.getByRole("button", { name: "Enter the Diagram: Catalog Internals" }),
	).toHaveText("Enter the Diagram");
	const cover = page.locator('[data-loading-child="orders_detail"]');
	await expect(cover).toHaveCSS("opacity", "1");
	await expect(surface(page, "Orders API", "CHILD_DIAGRAMS")).toHaveCount(1);
	releaseChild();
	await expect(page).toHaveURL(/\?diagram=orders_detail$/);
	await settled(surface(page, "Order Worker"));
	expect(Date.now() - enteredAt).toBeGreaterThanOrEqual(1100);
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentIdentity);
	await expect(page.locator("html")).toHaveAttribute(
		"data-navigation-identity",
		"child-transition",
	);
	expect(await originalCanvas?.evaluate((canvas) => canvas.isConnected)).toBe(true);
	await expect(surface(page, "Orders API")).toHaveCount(0);

	expect(requestedChildren.get("orders_detail")).toBe(1);
	await page.reload();
	await expect(page).toHaveURL(/\?diagram=orders_detail$/);
	const back = page.getByRole("button", { name: "Back to Orders Overview" });
	const editorPanel = page.getByRole("region", { name: "Manifest source editor" });
	await expect(editorPanel).toBeVisible();
	for (const viewport of [
		{ width: 760, height: 560 },
		{ width: 1600, height: 1000 },
	]) {
		await page.setViewportSize(viewport);
		const buttonBounds = await back.boundingBox();
		const panelBounds = await editorPanel.boundingBox();
		expect(panelBounds!.y).toBeGreaterThan(buttonBounds!.y + buttonBounds!.height);
		expect(panelBounds!.y + panelBounds!.height).toBeLessThanOrEqual(viewport.height);
	}
	const toolbar = page
		.getByRole("button", { name: "Show diagram editor", exact: true })
		.or(page.getByRole("button", { name: "Hide diagram editor", exact: true }))
		.locator("..");
	for (const property of [
		"background-image",
		"background-color",
		"border-top-color",
		"backdrop-filter",
		"box-shadow",
	]) {
		await expect(back).toHaveCSS(
			property,
			await toolbar.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property),
		);
	}
	await back.hover();
	// The floating return button can sit directly over a white diagram surface.
	const contrast = await back.evaluate((button) => {
		const ctx = document.createElement("canvas").getContext("2d")!;
		function luminance(color: string) {
			ctx.fillStyle = "white";
			ctx.fillRect(0, 0, 1, 1);
			ctx.fillStyle = color;
			ctx.fillRect(0, 0, 1, 1);
			const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (value) => {
				const channel = value / 255;
				return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		}
		const style = getComputedStyle(button);
		return (luminance(style.color) + 0.05) / (luminance(style.backgroundColor) + 0.05);
	});
	expect(contrast).toBeGreaterThanOrEqual(4.5);
	await back.click();
	await expect(page).toHaveURL(/\?diagram=orders_overview$/);
	await expect(page.locator('[data-returning-parent="revealing"]')).toHaveCSS("opacity", "0", {
		timeout: 15_000,
	});
	await expect(card).toBeVisible();
	await expect(surface(page, "Order Worker")).toHaveCount(0);
});

test("switches semantic colors across the scene, controls, cards, and editor", async ({
	page,
}, testInfo) => {
	test.slow();
	await page.setViewportSize({ width: 1100, height: 720 });
	await page.route("**/graphql", (route) =>
		route.fulfill({
			json: {
				data: route.request().postDataJSON().query.includes("GetBlocks")
					? { blocks }
					: { scryrMaps: [], manifestDocument: null },
			},
		}),
	);
	await page.goto(base);
	const card = surface(page, "Orders API");
	const chooser = page.getByRole("button", { name: "Choose diagram theme" });
	let previous = "";
	let toolbarInk: string[] | undefined;
	const panel = page.getByRole("region", { name: "Manifest source editor" });
	const editor = panel.locator(".cm-editor");
	const toolbar = page
		.getByRole("button", { name: /diagram editor$/i })
		.first()
		.locator("..");
	let previousSource: string[] | undefined;
	const families = new Set<string>();
	await expect(card).toBeVisible({ timeout: 60_000 });
	for (const name of [
		"Industrial Forest",
		"Luminous Crystal",
		"Scholarly Grimoire",
		"Celestial Observatory",
		"Porcelain Reverie",
		"Sunken Sanctuary",
		"Velvet Oracle",
	]) {
		// The tray can remount while the new scene loads.
		const option = page.getByRole("button", { name: new RegExp(name) });
		await expect(async () => {
			if (!(await option.isVisible())) await chooser.click({ timeout: 10_000 });
			await expect(option).toBeVisible();
		}).toPass({ timeout: 60_000 });
		await option.click();
		await expect(card).toBeVisible({ timeout: 60_000 });
		const typography = await card.evaluate(async (el) => {
			const style = getComputedStyle(el);
			const family = style.fontFamily;
			const faces = await document.fonts.load(`14px ${family}`);
			const context = document.createElement("canvas").getContext("2d")!;
			context.font = `100px ${family}`;
			return {
				family,
				loaded: faces.length,
				size: style.fontSize,
				xHeight: context.measureText("x").actualBoundingBoxAscent,
			};
		});
		expect(typography.loaded).toBeGreaterThan(0);
		expect(families.has(typography.family)).toBe(false);
		families.add(typography.family);
		await expect(chooser).toHaveCSS("font-family", typography.family);
		expect(typography.size).toBe("14px");
		expect(typography.xHeight).toBeGreaterThanOrEqual(48);
		expect(typography.xHeight).toBeLessThanOrEqual(55);
		await expect(card).toHaveCSS(
			"color",
			await card.evaluate((el) => {
				const ink = document.createElement("span");
				ink.style.color = getComputedStyle(el).getPropertyValue("--card-text");
				return ink.style.color;
			}),
		);
		const inks = await Promise.all([
			chooser.evaluate((el) => getComputedStyle(el).color),
			page
				.getByRole("button", { name: /diagram editor$/i })
				.first()
				.evaluate((el) => getComputedStyle(el).getPropertyValue("--foreground")),
		]);
		for (const property of [
			"background-color",
			"background-image",
			"box-shadow",
			"border-top-color",
			"backdrop-filter",
			"color",
		]) {
			await expect(panel).toHaveCSS(
				property,
				await toolbar.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property),
			);
		}
		const source = await editor.evaluate((el) => [
			getComputedStyle(el).color,
			getComputedStyle(el).backgroundColor,
		]);
		if (previousSource) {
			expect(source[0]).not.toBe(previousSource[0]);
			expect(source[1]).not.toBe(previousSource[1]);
		}
		previousSource = source;
		if (toolbarInk) expect(inks).toEqual(toolbarInk);
		toolbarInk = inks;
		const palette = await page.evaluate(() => {
			const root = getComputedStyle(document.documentElement);
			return ["--popover", "--card-text", "--editor-panel", "--scene-pulse-halo"].map((token) =>
				root.getPropertyValue(token),
			);
		});
		expect(palette.every(Boolean)).toBe(true);
		expect(palette.join()).not.toBe(previous);
		previous = palette.join();
		await capture(page, testInfo, name.replaceAll(" ", "-"));
	}
});
