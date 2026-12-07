import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";

const host = "127.0.0.1";
const port = Number(process.env.SCRYR_LOCAL_RUNTIME_PORT ?? 4300);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
	throw new Error("SCRYR_LOCAL_RUNTIME_PORT must be a TCP port between 1 and 65535.");
}
const authority = `${host}:${port}`;
const origin = `http://${authority}`;
const serviceId = /^[a-z0-9][a-z0-9._-]{0,127}$/u;
const loopbackHosts = new Set([host, "[::1]"]);
const logLimit = 16 * 1024;
const operationStates = new Map([
	["start", "Starting"],
	["restart", "Restarting"],
	["stop", "Stopping"],
]);

function loadServices(config) {
	if (!Array.isArray(config.services) || config.services.length === 0) {
		throw new Error("The runtime configuration needs at least one service.");
	}
	const services = new Map();
	const addresses = new Set();
	for (const { id, name, start, health, projectDir = process.cwd() } of config.services) {
		if (
			typeof id !== "string" ||
			!serviceId.test(id) ||
			services.has(id) ||
			typeof name !== "string" ||
			!name.trim() ||
			typeof projectDir !== "string" ||
			!isAbsolute(projectDir) ||
			!Array.isArray(start) ||
			!start[0] ||
			start.some((argument) => typeof argument !== "string" || argument.includes("\0"))
		) {
			throw new Error("Each service needs a unique ID, a name, and a start argument vector.");
		}
		const probe = new URL(health);
		const tcp = probe.protocol === "tcp:";
		const address = `${probe.hostname}:${probe.port || 80}`;
		if (
			(!tcp && probe.protocol !== "http:") ||
			(tcp && (!probe.port || !["", "/"].includes(probe.pathname) || probe.search || probe.hash)) ||
			probe.port === "0" ||
			!loopbackHosts.has(probe.hostname) ||
			probe.username ||
			probe.password ||
			addresses.has(address) ||
			address === authority
		) {
			throw new Error(`Service ${id} needs a dedicated loopback HTTP or TCP probe address.`);
		}
		addresses.add(address);
		services.set(id, { id, name, start, probe, projectDir });
	}
	return services;
}

function permittedOrigins(controlOrigins) {
	if (!Array.isArray(controlOrigins)) throw new Error("Expected a list of local control origins.");
	const allowed = new Set([origin]);
	for (const entry of controlOrigins) {
		const endpoint = new URL(entry);
		if (
			endpoint.protocol !== "http:" ||
			!loopbackHosts.has(endpoint.hostname) ||
			endpoint.href !== `${endpoint.origin}/`
		) {
			throw new Error("Runtime controls need a loopback HTTP origin.");
		}
		allowed.add(endpoint.origin);
		endpoint.hostname = "localhost";
		allowed.add(endpoint.origin);
	}
	return allowed;
}

function probePort({ hostname, port }) {
	return new Promise((resolve) => {
		const socket = createConnection({
			host: hostname.replace(/^\[|\]$/gu, ""),
			port: Number(port || 80),
		});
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
	if (url.protocol === "tcp:") {
		const listening = await probePort(url);
		return { ready: listening, listening, detail: listening ? "TCP port open" : "No listener" };
	}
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
		if (service.processGroup === processGroup) service.processGroup = undefined;
	} finally {
		processGroup.stopping = undefined;
	}
}

function captureOutput(stream, destination, logs) {
	stream.on("data", (chunk) => {
		const previousBytes = logLimit - chunk.length;
		logs.output =
			previousBytes > 0
				? Buffer.concat([logs.output.subarray(-previousBytes), chunk])
				: Buffer.from(chunk.subarray(-logLimit));
	});
	stream.pipe(destination, { end: false });
}

async function startService(service, isClosing, restarting) {
	// A terminating process can release its group before its listening socket disappears.
	const deadline = Date.now() + (restarting ? 1000 : 0);
	while (await probePort(service.probe)) {
		if (Date.now() >= deadline || isClosing()) {
			throw new Error("The service port is occupied by a process outside this runner.");
		}
		await delay(50);
	}
	if (isClosing()) throw new Error("The runner is shutting down.");
	const [command, ...args] = service.start;
	const child = spawn(command, args, {
		cwd: service.projectDir,
		detached: true,
		stdio: ["ignore", "pipe", "pipe"],
	});
	const logs = { output: Buffer.alloc(0) };
	captureOutput(child.stdout, process.stdout, logs);
	captureOutput(child.stderr, process.stderr, logs);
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
		child.once("spawn", () => {
			service.logs = logs;
			resolve();
		});
		child.once("error", (error) => {
			if (!processGroup.pid) service.processGroup = undefined;
			reject(new Error(`Could not start the command (${error.code ?? "spawn failure"}).`));
		});
	});
}

async function observe(service, includeLogs) {
	const { id, name, probe } = service;
	const check = await probeService(probe);
	const managed = signalGroup(service.processGroup, 0);
	const starting = managed && Date.now() - service.processGroup.startedAt < 60_000;
	let state = "Stopped";
	if (service.operation) state = operationStates.get(service.operation);
	else if (check.ready) state = managed ? "Ready" : "Ready · external";
	else if (check.listening) state = managed ? "Unhealthy" : "Unhealthy · external";
	else if (service.error) state = "Failed";
	else if (managed) state = starting ? "Starting" : "Unhealthy";
	const logs = includeLogs && (managed || !check.listening) ? service.logs?.output : undefined;
	return {
		id,
		name,
		state,
		detail: service.error ?? check.detail,
		checkedAt: new Date().toISOString(),
		canStart: !service.operation && !managed && !check.listening,
		canRestart: !service.operation && managed,
		canStop: !service.operation && managed,
		logs: logs?.length ? stripVTControlCharacters(logs.toString("utf8")) : undefined,
	};
}

function selectServices(services, url) {
	if (!url.searchParams.has("ids")) return [...services.values()];
	const ids = url.searchParams.get("ids").split(",");
	if (ids.length > 32 || ids.some((id) => !serviceId.test(id))) return null;
	return [...new Set(ids)].map((id) => services.get(id) ?? { id, name: id });
}

function send(response, status, body) {
	response.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
	});
	response.end(JSON.stringify(body));
}

async function actionRequest(request, response, services, isClosing) {
	if (!request.headers.origin) return send(response, 403, { error: "Origin required." });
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
	if (action === "check") return send(response, 200, await observe(service, true));
	if (!operationStates.has(action)) {
		return send(response, 400, { error: "Unknown action." });
	}
	if (isClosing() || service.operation) {
		return send(response, 409, { error: "Another service operation is in progress." });
	}
	const managed = signalGroup(service.processGroup, 0);
	if (action === "start" && managed) return send(response, 409, { error: "Already managed." });
	if (action !== "start" && !managed) {
		const verb = action === "stop" ? "Stop" : "Restart";
		return send(response, 409, { error: `${verb} requires a process started by this runner.` });
	}
	service.operation = action;
	try {
		if (action !== "start") await stopService(service);
		if (action !== "stop") await startService(service, isClosing, action === "restart");
		else service.error = undefined;
	} catch (error) {
		return send(response, 409, { error: error.message });
	} finally {
		service.operation = undefined;
	}
	return send(response, 200, await observe(service, true));
}

const config = JSON.parse(readFileSync(0, "utf8"));
const services = loadServices(config);
const allowedOrigins = permittedOrigins(config.controlOrigins);
let closing = false;

const server = createServer(
	{ requestTimeout: 5000, headersTimeout: 5000 },
	async (request, response) => {
		try {
			if (request.headers.host !== authority)
				return send(response, 403, { error: "Host rejected." });
			const requestOrigin = request.headers.origin;
			response.setHeader("Vary", "Origin");
			if (requestOrigin) {
				if (!allowedOrigins.has(requestOrigin))
					return send(response, 403, { error: "Origin rejected." });
				response.setHeader("Access-Control-Allow-Origin", requestOrigin);
			}
			const url = new URL(request.url, origin);
			if (request.method === "OPTIONS" && url.pathname === "/api/action") {
				if (!requestOrigin || request.headers["access-control-request-method"] !== "POST")
					return send(response, 403, { error: "Preflight rejected." });
				response.writeHead(204, {
					"Access-Control-Allow-Methods": "POST",
					"Access-Control-Allow-Headers": "Content-Type",
				});
				return response.end();
			}
			if (request.method === "GET" && url.pathname === "/api/services") {
				const selected = selectServices(services, url);
				if (!selected?.length) return send(response, 400, { error: "Invalid service selection." });
				const states = await Promise.all(
					selected.map(async (service) =>
						service.probe
							? observe(service, Boolean(requestOrigin))
							: {
									id: service.id,
									name: service.name,
									state: "Unconfigured",
									detail: "Declare this service in the local index.scry.",
								},
					),
				);
				return send(response, 200, states);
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
