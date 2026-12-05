import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const host = "127.0.0.1";
const port = 4300;
const authority = `${host}:${port}`;
const origin = `http://${authority}`;
const serviceId = /^[a-z0-9][a-z0-9._-]{0,127}$/u;
const loopbackHosts = new Set([host, "[::1]"]);

function loadServices(config) {
	if (!Array.isArray(config.services) || config.services.length === 0) {
		throw new Error("The runtime configuration needs at least one service.");
	}
	const services = new Map();
	const addresses = new Set();
	for (const { id, name, start, health } of config.services) {
		if (
			typeof id !== "string" ||
			!serviceId.test(id) ||
			services.has(id) ||
			typeof name !== "string" ||
			!name.trim() ||
			!Array.isArray(start) ||
			!start[0] ||
			start.some((argument) => typeof argument !== "string" || argument.includes("\0"))
		) {
			throw new Error("Each service needs a unique ID, a name, and a start argument vector.");
		}
		const probe = new URL(health);
		const address = probe.host;
		if (
			probe.protocol !== "http:" ||
			!loopbackHosts.has(probe.hostname) ||
			probe.username ||
			probe.password ||
			addresses.has(address) ||
			address === authority
		) {
			throw new Error(`Service ${id} needs a dedicated loopback HTTP probe address.`);
		}
		addresses.add(address);
		services.set(id, { id, name, start, probe });
	}
	return services;
}

function loadFrameOrigins(value) {
	if (!Array.isArray(value)) throw new Error("frameOrigins must be an array of loopback origins.");
	for (const entry of value) {
		const frame = new URL(entry);
		if (
			frame.origin !== entry ||
			frame.protocol !== "http:" ||
			!(loopbackHosts.has(frame.hostname) || frame.hostname === "localhost")
		) {
			throw new Error("Embedded runtime controls require exact loopback HTTP frame origins.");
		}
	}
	return value;
}

function probePort({ hostname, port }) {
	return new Promise((resolve) => {
		const socket = createConnection({ host: hostname.replace(/^\[|\]$/gu, ""), port: +port || 80 });
		const finish = (bound) => {
			socket.destroy();
			resolve(bound);
		};
		socket.setTimeout(700, () => finish(false));
		socket.once("connect", () => finish(true));
		socket.once("error", () => finish(false));
	});
}

async function probeService(url) {
	try {
		const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(1500) });
		await response.body?.cancel();
		return { ready: response.ok, listening: true, detail: `HTTP ${response.status}` };
	} catch {
		const listening = await probePort(url);
		return { ready: false, listening, detail: listening ? "HTTP probe failed" : "No listener" };
	}
}

function signalGroup(processGroup, signal) {
	if (!processGroup?.pid) return false;
	try {
		process.kill(-processGroup.pid, signal);
		return true;
	} catch (error) {
		if (error.code === "ESRCH") return false;
		throw error;
	}
}

async function terminateGroup(processGroup) {
	for (const signal of ["SIGTERM", "SIGKILL"]) {
		if (!signalGroup(processGroup, signal)) break;
		const deadline = Date.now() + 1500;
		while (Date.now() < deadline && signalGroup(processGroup, 0)) {
			await delay(50);
		}
		if (!signalGroup(processGroup, 0)) break;
	}
	if (signalGroup(processGroup, 0)) throw new Error("The previous process group is still running.");
}

async function stopService(service) {
	const processGroup = service.processGroup;
	if (!processGroup) return;
	processGroup.stopping ??= terminateGroup(processGroup);
	try {
		await processGroup.stopping;
	} finally {
		if (service.processGroup === processGroup) service.processGroup = undefined;
	}
}

async function startService(service, isClosing) {
	if (await probePort(service.probe)) {
		throw new Error("The service port is occupied by a process outside this runner.");
	}
	if (isClosing()) throw new Error("The runner is shutting down.");
	const [command, ...args] = service.start;
	const child = spawn(command, args, { detached: true, stdio: ["ignore", "inherit", "inherit"] });
	const processGroup = { pid: child.pid, startedAt: Date.now() };
	service.processGroup = processGroup;
	service.error = undefined;
	child.once("exit", (code, signal) => {
		if (service.processGroup !== processGroup || processGroup.stopping) return;
		service.error = signal ? `Process exited on ${signal}` : `Process exited with code ${code}`;
		// A foreground command can exit before its descendants. Reap its group promptly.
		void stopService(service).catch((error) => console.error(`${service.name}: ${error.message}`));
	});
	await new Promise((resolve, reject) => {
		child.once("spawn", resolve);
		child.once("error", (error) => {
			if (!processGroup.pid) service.processGroup = undefined;
			reject(new Error(`Could not start the command (${error.code ?? "spawn failure"}).`));
		});
	});
}

async function observe(service) {
	const { id, name, probe } = service;
	const check = await probeService(probe);
	const managed = signalGroup(service.processGroup, 0);
	const starting = managed && Date.now() - service.processGroup.startedAt < 60_000;
	let state = "Stopped";
	if (service.operation) state = service.operation === "restart" ? "Restarting" : "Starting";
	else if (check.ready) state = managed ? "Ready" : "Ready · external";
	else if (check.listening) state = managed ? "Unhealthy" : "Unhealthy · external";
	else if (service.error) state = "Failed";
	else if (managed) state = starting ? "Starting" : "Unhealthy";
	return {
		id,
		name,
		state,
		detail: service.error ?? check.detail,
		checkedAt: new Date().toISOString(),
		canStart: !service.operation && !managed && !check.listening,
		canRestart: !service.operation && managed,
	};
}

function selectServices(services, url) {
	if (!url.searchParams.has("ids")) return [...services.values()];
	const ids = url.searchParams.get("ids").split(",");
	if (ids.length > 32 || ids.some((id) => !serviceId.test(id))) return null;
	return [...new Set(ids)].map((id) => services.get(id) ?? { id, name: id });
}

function send(
	response,
	status,
	body,
	type = "application/json; charset=utf-8",
	ancestors = "'none'",
) {
	response.writeHead(status, {
		"Content-Type": type,
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "no-referrer",
		"Content-Security-Policy": `default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors ${ancestors}`,
	});
	response.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
}

async function actionRequest(request, response, services, isClosing) {
	if (request.headers.origin !== origin) return send(response, 403, { error: "Origin rejected." });
	if (
		request.headers["content-type"] !== "application/json" ||
		!/^\d{1,4}$/u.test(request.headers["content-length"] ?? "") ||
		Number(request.headers["content-length"]) > 1024
	) {
		return send(response, 400, { error: "A small JSON request is required." });
	}
	let action;
	let service;
	try {
		const { id, action: requestedAction } = await new Response(request).json();
		action = requestedAction;
		service = services.get(id);
	} catch {
		return send(response, 400, { error: "Invalid action request." });
	}
	if (!service) return send(response, 404, { error: "Unknown service." });
	if (action === "check") return send(response, 200, await observe(service));
	if (action !== "start" && action !== "restart") {
		return send(response, 400, { error: "Unknown action." });
	}
	if (isClosing() || service.operation) {
		return send(response, 409, { error: "Another service operation is in progress." });
	}
	const managed = signalGroup(service.processGroup, 0);
	if (action === "start" && managed) return send(response, 409, { error: "Already managed." });
	if (action === "restart" && !managed) {
		return send(response, 409, { error: "Restart requires a process started by this runner." });
	}
	service.operation = action;
	try {
		if (action === "restart") await stopService(service);
		await startService(service, isClosing);
	} catch (error) {
		return send(response, 409, { error: error.message });
	} finally {
		service.operation = undefined;
	}
	return send(response, 200, await observe(service));
}

const config = JSON.parse(
	await readFile(process.argv[2] ?? new URL("services.json", import.meta.url), "utf8"),
);
const services = loadServices(config);
const frameOrigins = loadFrameOrigins(config.frameOrigins ?? []);
const [html, css, javascript] = await Promise.all(
	["index.html", "style.css", "browser.mjs"].map((path) =>
		readFile(new URL(path, import.meta.url), "utf8"),
	),
);
let closing = false;
const server = createServer(
	{ requestTimeout: 5000, headersTimeout: 5000 },
	async (request, response) => {
		try {
			if (request.headers.host !== authority)
				return send(response, 403, { error: "Host rejected." });
			const url = new URL(request.url, origin);
			if (request.method === "GET") {
				switch (url.pathname) {
					case "/":
						return send(response, 200, html, "text/html; charset=utf-8");
					case "/services":
						return send(
							response,
							200,
							html,
							"text/html; charset=utf-8",
							frameOrigins.join(" ") || "'none'",
						);
					case "/style.css":
						return send(response, 200, css, "text/css; charset=utf-8");
					case "/browser.mjs":
						return send(response, 200, javascript, "text/javascript; charset=utf-8");
					case "/api/services": {
						const selected = selectServices(services, url);
						if (!selected?.length)
							return send(response, 400, { error: "Invalid service selection." });
						const states = await Promise.all(
							selected.map(async (service) =>
								service.probe
									? observe(service)
									: {
											id: service.id,
											name: service.name,
											state: "Unconfigured",
											detail: "Add this service to the runner configuration.",
										},
							),
						);
						return send(response, 200, states);
					}
				}
			}
			if (request.method === "POST" && url.pathname === "/api/action") {
				return await actionRequest(request, response, services, () => closing);
			}
			return send(response, 404, { error: "Route not found." });
		} catch (error) {
			console.error(error);
			if (!response.headersSent) send(response, 500, { error: "Runtime request failed." });
		}
	},
);

async function shutdown() {
	if (closing) return;
	closing = true;
	server.close();
	for (const service of services.values()) {
		while (service.operation) await delay(50);
		try {
			await stopService(service);
		} catch (error) {
			console.error(`${service.name}: ${error.message}`);
			process.exitCode = 1;
		}
	}
}

server.listen(port, host, () => console.log(`Local runtime available at ${origin}/`));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
