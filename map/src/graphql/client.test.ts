import { parse } from "graphql";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
	graphqlFetcher,
	setClerkTokenGetter,
	resolveGraphqlEndpoint,
	resolveSameOriginGraphqlEndpoint,
	shouldRetrySameOriginGraphqlEndpoint,
} from "./client";
import { HealthCheckDocument } from "./generated";

describe("GraphQL client endpoint resolution", () => {
	it("resolves embedded relative endpoints against the served UI origin", () => {
		expect(resolveGraphqlEndpoint("/graphql", "http://127.0.0.1:8000")).toBe(
			"http://127.0.0.1:8000/graphql",
		);
	});

	it("keeps absolute development endpoints unchanged", () => {
		expect(resolveGraphqlEndpoint("http://localhost:8000/graphql", "http://127.0.0.1:3000")).toBe(
			"http://localhost:8000/graphql",
		);
	});

	it("can retry local-auth endpoints against the current UI origin", () => {
		expect(
			shouldRetrySameOriginGraphqlEndpoint(
				"http://localhost:8000/graphql",
				"local",
				"http://127.0.0.1:18080",
			),
		).toBe(true);
	});

	it("does not retry cloud auth endpoints against the current UI origin", () => {
		expect(
			shouldRetrySameOriginGraphqlEndpoint(
				"https://scryr.app/graphql",
				"clerk",
				"http://127.0.0.1:8000",
			),
		).toBe(false);
	});

	it("does not retry when the endpoint already matches same-origin GraphQL", () => {
		const endpoint = resolveSameOriginGraphqlEndpoint("http://127.0.0.1:8000");

		expect(shouldRetrySameOriginGraphqlEndpoint(endpoint, "local", "http://127.0.0.1:8000")).toBe(
			false,
		);
	});
});

describe("GraphQL requests", () => {
	afterEach(() => {
		setClerkTokenGetter(null);
		vi.unstubAllGlobals();
	});

	it("posts a named document with variables and the current session token", async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json({ data: { name: "API" } }));
		vi.stubGlobal("fetch", fetch);
		setClerkTokenGetter(async () => "token");
		const document = parse("query Name($id: ID!) { name(id: $id) }");

		await expect(graphqlFetcher(document, { id: "1" })()).resolves.toEqual({ name: "API" });

		const [, request] = fetch.mock.calls[0]!;
		expect(request.method).toBe("POST");
		expect(request.headers.Authorization).toBe("Bearer token");
		expect(JSON.parse(request.body)).toMatchObject({
			query: expect.stringContaining("query Name"),
			variables: { id: "1" },
			operationName: "Name",
		});
	});

	it("sends the text of a generated query document", async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json({ data: { health: "ok" } }));
		vi.stubGlobal("fetch", fetch);
		setClerkTokenGetter(async () => "token");

		await graphqlFetcher(HealthCheckDocument)();

		const [, request] = fetch.mock.calls[0]!;
		expect(JSON.parse(request.body)).toMatchObject({
			query: HealthCheckDocument.toString(),
			operationName: "HealthCheck",
		});
	});

	it("rejects partial data when the API reports a GraphQL error", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValue(
				Response.json({ data: { name: null }, errors: [{ message: "Permission denied" }] }),
			);
		vi.stubGlobal("fetch", fetch);
		setClerkTokenGetter(async () => "token");
		await expect(graphqlFetcher("{ name }")()).rejects.toThrow(
			"GraphQL API returned an error: Permission denied",
		);
		expect(fetch).toHaveBeenCalledTimes(1);
	});
});
