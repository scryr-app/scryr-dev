// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import typescriptLogo from "../icons/typescript.svg?url";
import { CardCloseContext } from "./CardTitle";
import { InfoCard } from "./InfoCard";

afterEach(cleanup);

it("renders complete metadata and every resource without shortening the content", () => {
	const description =
		"This service has a detailed description with important deployment constraints. ".repeat(12);
	render(
		<InfoCard
			classification="Classification.public_api"
			description={description}
			version="2.3.4"
			languages={["typescript", "python"]}
			frameworks={["react", "nextjs", "express", "angular"]}
			deployments={["ec2", "terraform"]}
			owners="Platform engineering"
			metricTools={["prometheus", "jaeger", "loki", "prometheus"]}
			docs={[
				{ siteName: "User guide", httpUrl: "https://example.com/guide" },
				{ siteName: "API reference", httpUrl: "https://example.com/api" },
			]}
			website={[
				{ siteName: "Source", httpUrl: "https://example.com/source" },
				{ siteName: "Status", httpUrl: "https://example.com/status" },
			]}
		/>,
	);
	const article = screen.getByRole("article", { name: "Service information" });
	expect(article.textContent).toContain(description.trim());
	expect(screen.getByText("v2.3.4")).toBeTruthy();
	expect(screen.getByText("Public API")).toBeTruthy();
	expect(screen.getByText("Platform engineering")).toBeTruthy();
	const stack = screen.getByRole("region", { name: "Stack" });
	for (const name of ["Angular", "Python", "Terraform"]) {
		const chip = within(stack).getByRole("link", { name });
		expect(chip.getAttribute("title")).toBe(name);
		expect(chip.textContent).toBe("");
	}
	expect(within(stack).getAllByRole("listitem")).toHaveLength(8);
	expect(screen.queryByText("Auth")).toBeNull();
	expect(
		within(screen.getByRole("region", { name: "Metric tools" })).getAllByRole("listitem"),
	).toHaveLength(3);
	const resources = within(screen.getByRole("navigation", { name: "Service resources" }));
	const links = resources.getAllByRole("link");
	expect(links).toHaveLength(4);
	expect(resources.getByRole("link", { name: "User guide" }).getAttribute("href")).toBe(
		"https://example.com/guide",
	);
	expect(resources.getByRole("link", { name: "Status" }).getAttribute("href")).toBe(
		"https://example.com/status",
	);
	for (const link of links) {
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.getAttribute("rel")).toBe("noopener noreferrer");
	}
});

it("uses browser SVG assets and renders unknown classifications without dropping their label", () => {
	const { container } = render(
		<InfoCard classification="custom_service" languages={["typescript"]} />,
	);
	expect(screen.getByText("Custom service")).toBeTruthy();
	expect(container.querySelector("svg path")).toBeTruthy();
	const logo = container.querySelector("img");
	expect(logo?.getAttribute("src")).toBe(typescriptLogo);
	expect(logo?.getAttribute("alt")).toBe("");
});

it("does not turn unsafe or malformed resource URLs into links", () => {
	render(
		<InfoCard
			docs={[
				{ siteName: "Script", httpUrl: "javascript:alert(1)" },
				{ siteName: "Data", httpUrl: "data:text/html,bad" },
				{ siteName: "Malformed", httpUrl: "not a URL" },
				{ siteName: "Docs", httpUrl: "https://example.com/docs" },
			]}
			website={[
				{ siteName: "Unsafe", httpUrl: "javascript:alert(1)" },
				{ siteName: "Local", httpUrl: "http://localhost:8000/health" },
			]}
		/>,
	);
	const links = within(screen.getByRole("navigation", { name: "Service resources" })).getAllByRole(
		"link",
	);
	expect(links.map((link) => link.getAttribute("href"))).toEqual([
		"https://example.com/docs",
		"http://localhost:8000/health",
	]);
	expect(screen.queryByRole("link", { name: "Unsafe" })).toBeNull();
});

it("renders empty cards and all unique diagram names as ordinary DOM", () => {
	const view = render(<InfoCard />);
	expect(screen.getByText("No service details provided.")).toBeTruthy();
	view.rerender(<InfoCard diagrams={["Services", "Data", "Services", "  "]} />);
	expect(
		within(screen.getByRole("region", { name: "Related diagrams" })).getAllByRole("listitem"),
	).toHaveLength(2);
	expect(screen.getByText("Services")).toBeTruthy();
	expect(screen.getByText("Data")).toBeTruthy();
});

it("keeps version-only metadata in the body and shows a working close button only in focus", () => {
	const close = vi.fn();
	const view = render(<InfoCard version="1.2.3" />);
	expect(
		within(screen.getByRole("region", { name: "Service details" })).getByText("v1.2.3"),
	).toBeTruthy();
	expect(screen.queryByText("No service details provided.")).toBeNull();
	expect(screen.queryByRole("button", { name: "Close focus mode" })).toBeNull();
	view.rerender(
		<CardCloseContext.Provider value={close}>
			<InfoCard version="1.2.3" />
		</CardCloseContext.Provider>,
	);
	const button = screen.getByRole("button", { name: "Close focus mode" });
	expect(button.closest("header")).toBeTruthy();
	fireEvent.click(button);
	expect(close).toHaveBeenCalledOnce();
});
