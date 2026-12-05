const embedded = location.pathname === "/services";
if (embedded) document.documentElement.classList.add("embedded");

const list = document.querySelector("#services");
const connection = document.querySelector("#connection");
const template = document.querySelector("#service-row");
const rows = new Map();
let generation = 0;

async function request(path, options) {
	const response = await fetch(path, { ...options, signal: AbortSignal.timeout(9000) });
	const body = await response.json();
	if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
	return body;
}

function render(row) {
	const { service, working, name, state, detail, buttons } = row;
	name.textContent = service.name;
	state.textContent = service.state;
	state.dataset.state = service.state.split(" · ")[0].toLowerCase();
	detail.textContent = service.detail;
	detail.title = service.checkedAt
		? `Checked at ${new Date(service.checkedAt).toLocaleTimeString()}`
		: "";
	buttons.start.disabled = working || !service.canStart;
	buttons.restart.disabled = working || !service.canRestart;
	buttons.check.disabled = working || service.state === "Unconfigured";
	buttons.restart.title = service.state.endsWith(" · external")
		? "Stop this process in its original terminal before starting it here."
		: "";
}

function createRow(service) {
	const element = template.content.firstElementChild.cloneNode(true);
	const buttons = Object.fromEntries(
		Array.from(element.querySelectorAll("button"), (button) => [button.dataset.action, button]),
	);
	const row = {
		service,
		working: false,
		name: element.querySelector("h2"),
		state: element.querySelector(".state"),
		detail: element.querySelector(".detail"),
		feedback: element.querySelector(".feedback"),
		buttons,
	};
	for (const [action, button] of Object.entries(buttons)) {
		button.setAttribute("aria-label", `${button.textContent} ${service.name}`);
		button.addEventListener("click", () => act(row, action));
	}
	list.append(element);
	rows.set(service.id, row);
	return row;
}

async function act(row, action) {
	row.working = true;
	row.feedback.hidden = true;
	generation++;
	render(row);
	try {
		row.service = await request("/api/action", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id: row.service.id, action }),
		});
		row.feedback.textContent =
			action === "check"
				? `Checked at ${new Date(row.service.checkedAt).toLocaleTimeString()}`
				: action === "restart"
					? "Restart requested."
					: "Start requested.";
	} catch (error) {
		row.feedback.textContent = error.message;
	} finally {
		generation++;
		row.working = false;
		row.feedback.hidden = false;
		render(row);
	}
}

async function refresh() {
	const currentGeneration = generation;
	try {
		const services = await request(`/api/services${embedded ? location.search : ""}`);
		if (generation !== currentGeneration) return;
		connection.hidden = true;
		for (const service of services) {
			const row = rows.get(service.id) ?? createRow(service);
			if (row.working) continue;
			row.service = service;
			render(row);
		}
	} catch (error) {
		connection.textContent = error.message;
		connection.hidden = false;
	} finally {
		setTimeout(refresh, 3000);
	}
}

if (embedded) window.parent.postMessage("scryr-local-runtime-ready", "*");
void refresh();
