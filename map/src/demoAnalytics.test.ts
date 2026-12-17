import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const send = vi.fn();

beforeEach(() => {
	vi.resetModules();
	vi.stubEnv("VITE_SCRYR_AUTH_MODE", "demo");
	vi.stubEnv("VITE_POSTHOG_PROJECT_TOKEN", "public-test-key");
	vi.stubGlobal("window", { location: { hostname: "scryr.app" } });
	vi.stubGlobal("document", { referrer: "https://scryr.dev/private?secret=value" });
	vi.stubGlobal("navigator", {});
	vi.stubGlobal("fetch", send.mockReset().mockResolvedValue(undefined));
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

it("counts milestones once per load with an ephemeral ID and only coarse attribution", async () => {
	const { trackDemo } = await import("./demoAnalytics");
	trackDemo("demo_arrived");
	trackDemo("demo_arrived");
	trackDemo("demo_card_selected");
	trackDemo("demo_camera_moved");
	trackDemo("demo_map_ready");
	trackDemo("demo_camera_moved");
	trackDemo("demo_camera_moved");
	expect(send).toHaveBeenCalledTimes(3);
	const [url, options] = send.mock.calls[0]!;
	expect(url).toBe("https://us.i.posthog.com/i/v0/e/");
	expect(options).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
	const payloads = send.mock.calls.map(([, request]) => JSON.parse(request.body));
	const id = payloads[0].properties.distinct_id;
	expect(id).toBeTruthy();
	expect(payloads.map((p) => p.event)).toEqual([
		"demo_arrived",
		"demo_map_ready",
		"demo_camera_moved",
	]);
	for (const payload of payloads) {
		expect(payload.properties).toEqual({
			distinct_id: id,
			$host: "scryr.app",
			$process_person_profile: false,
			$geoip_disable: true,
			from_docs: true,
		});
	}
	vi.resetModules();
	vi.stubGlobal("document", { referrer: "https://scryr.dev.example.org/" });
	(await import("./demoAnalytics")).trackDemo("demo_arrived");
	const next = JSON.parse(send.mock.calls[3]![1].body);
	expect(next.properties.distinct_id).not.toBe(id);
	expect(next.properties.from_docs).toBe(false);
});

it.each(["local", "clerk"])("never sends in %s mode", async (mode) => {
	vi.stubEnv("VITE_SCRYR_AUTH_MODE", mode);
	(await import("./demoAnalytics")).trackDemo("demo_arrived");
	expect(send).not.toHaveBeenCalled();
});

it("skips previews, DNT and unconfigured builds", async () => {
	const { trackDemo } = await import("./demoAnalytics");
	window.location.hostname = "localhost";
	trackDemo("demo_arrived");
	window.location.hostname = "scryr.app";
	vi.stubGlobal("navigator", { doNotTrack: "1" });
	trackDemo("demo_arrived");
	vi.stubGlobal("navigator", {});
	vi.stubEnv("VITE_POSTHOG_PROJECT_TOKEN", "");
	trackDemo("demo_arrived");
	expect(send).not.toHaveBeenCalled();
});

it("keeps working when analytics is blocked", async () => {
	const { trackDemo } = await import("./demoAnalytics");
	send.mockRejectedValueOnce(new Error("blocked"));
	trackDemo("demo_arrived");
	send.mockImplementationOnce(() => {
		throw new Error("blocked");
	});
	trackDemo("demo_access_granted");
	expect(send).toHaveBeenCalledTimes(2);
});
