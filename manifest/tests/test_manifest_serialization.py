"""Tests for Manifest dict() and to_dict() serialization output."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from scryr import DiagramTheme
from scryr.manifest import (
    Diagram,
    Forge,
    ForgeEnvDirective,
    ForgeTask,
    ForgeTaskBatch,
    ForgeTaskCommand,
    ForgeTool,
    Info,
    Link,
    Manifest,
    ManifestQuery,
)
from scryr.references import ForgeRef
from scryr.types import (
    CalendarVersion,
    Classification,
    DeploymentTarget,
    MetricTool,
    ProgrammingLanguage,
    SemVer,
    Url,
    WebFramework,
)


def test_diagram_theme_round_trips_and_can_be_omitted() -> None:
    """Publish valid presets while keeping the payload for unthemed diagrams intact."""
    for preset in DiagramTheme:
        diagram = Diagram(theme=preset)
        assert diagram.to_dict()["theme"] == preset.value
        assert Diagram.model_validate(diagram.to_dict()).theme is preset

    assert "theme" not in Diagram().to_dict()
    with pytest.raises(ValidationError, match="theme"):
        Diagram.model_validate({"theme": "Unknown"})


def test_manifest_dict_serializes_enums_and_version_to_strings() -> None:
    """Manifest.dict converts enums and version models into JSON-friendly identifiers."""
    manifest = Manifest(
        title="SerializeMe",
        classification=Classification.internal_api,
        info=Info(
            version=SemVer("1.2.3"),
            languages=[ProgrammingLanguage.javascript],
            frameworks=[WebFramework.express, WebFramework.nextjs],
            deployments=[DeploymentTarget.cloud_run, DeploymentTarget.terraform],
            metric_tools=[MetricTool.datadog, MetricTool.elk_stack, MetricTool.jaeger],
        ),
    )

    data = manifest.dict()

    info = data["info"]
    assert info["version"] == "1.2.3"
    assert info["languages"] == ["javascript"]
    assert info["frameworks"] == ["express", "nextjs"]
    assert info["deployments"] == ["cloud_run", "terraform"]
    assert data["classification"] == "internal_api"
    assert info["metricTools"] == ["datadog", "elk_stack", "jaeger"]
    assert data["icon"] == ""


def test_manifest_to_dict_returns_plain_json_safe_types() -> None:
    """to_dict returns JSON-safe primitives and lists, including version as a string."""
    manifest = Manifest(
        title="JsonSafe",
        info=Info(
            version=CalendarVersion("2026.3"),
            website=[Link(title="Example", http_url=Url("https://example.com"))],
            docs=[Link(title="Docs", http_url=Url("https://docs.example.com"))],
        ),
    )

    data = manifest.to_dict()

    assert isinstance(data, dict)
    assert data["info"]["version"] == "2026.3"
    assert data["info"]["website"] == [{"site_name": "Example", "http_url": "https://example.com"}]
    assert data["info"]["docs"] == [{"site_name": "Docs", "http_url": "https://docs.example.com"}]
    assert Manifest.model_validate(data).info == manifest.info


def test_manifest_exposes_embedded_section_constructors() -> None:
    """Manifest exposes short constructors for embedding typed sections."""
    manifest = Manifest(
        title="EmbeddedSections",
        info=Manifest.Info(description="visible"),
    )

    assert isinstance(manifest.info, Info)
    assert manifest.to_dict()["info"]["description"] == "visible"


def test_manifest_accepts_flat_section_constructor_fields() -> None:
    """Manifest accepts common section fields directly while serializing sections."""
    manifest = Manifest(
        title="FlatSections",
        description="visible",
        languages=[ProgrammingLanguage.javascript],
        frameworks=[WebFramework.nextjs],
    )

    data = manifest.to_dict()

    assert data["info"]["description"] == "visible"
    assert data["info"]["languages"] == ["javascript"]
    assert data["info"]["frameworks"] == ["nextjs"]


def test_forge_serializes_typed_mise_toml_sections() -> None:
    """Forge models keep mise.toml sections typed while serializing to JSON-safe values."""
    forge = Forge(
        identifier="Node Forge",
        tools={
            "node": ForgeTool(version="22", postinstall="corepack enable"),
            "python": "3.12",
        },
        env={
            "NODE_ENV": "development",
            "SECRET": ForgeEnvDirective(value="token", redact=True),
        },
        vars={"e2e_args": "--headless"},
        tasks={
            "dev": ForgeTask(run="npm run dev", depends="install"),
            "ci": ForgeTask(
                run=[
                    ForgeTaskCommand(task="lint"),
                    ForgeTaskBatch(tasks=["test", "build"]),
                    "echo done",
                ],
            ),
        },
        settings={"experimental": True},
        plugins={"node": "https://github.com/mise-plugins/mise-node"},
        redactions=["*_TOKEN"],
    )

    data = forge.to_dict()
    mise_data = forge.to_mise_dict()

    assert data["tools"]["node"]["version"] == "22"
    assert data["env"]["SECRET"]["redact"] is True
    assert mise_data["tasks"]["ci"]["run"][0]["task"] == "lint"
    assert mise_data["tasks"]["ci"]["run"][1]["tasks"] == ["test", "build"]
    assert "name" not in mise_data


def test_manifest_dict_respects_model_dump_kwargs() -> None:
    """Dict should forward model_dump kwargs rather than ignore them."""
    manifest = Manifest(title="IncludeOnly", info=Info(description="visible"))

    data = manifest.dict(include={"title"})

    assert data == {"name": "IncludeOnly"}


def test_manifest_does_not_default_icon_from_classification() -> None:
    """Manifest leaves icon empty when no icon is explicitly set."""
    manifest = Manifest(
        title="Worker",
        classification=Classification.worker,
    )

    assert manifest.icon == ""


def test_manifest_preserves_explicit_icon() -> None:
    """Manifest serializes explicitly supplied icons."""
    manifest = Manifest(
        title="Worker",
        icon="W",
        classification=Classification.worker,
    )

    assert manifest.to_dict()["icon"] == "W"


def test_diagram_serializes_included_manifests() -> None:
    """Diagram captures a high-level list of manifests to render together."""
    web = Manifest(title="Web", languages=[ProgrammingLanguage.typescript])
    api = Manifest(title="API", languages=[ProgrammingLanguage.python])
    diagram = Diagram(title="Product", description="Product surface", manifests=[web, api])

    data = diagram.to_dict()

    assert data["name"] == "Product"
    assert data["description"] == "Product surface"
    assert [manifest["name"] for manifest in data["manifests"]] == ["Web", "API"]


def test_manifest_query_filters_by_shorthand_and_list_fields() -> None:
    """ManifestQuery matches common Pydantic fields with compact keyword syntax."""
    api = Manifest(
        identifier="product-api",
        title="API",
        languages=[ProgrammingLanguage.python],
        frameworks=[WebFramework.fastapi],
        tags=["backend", "public"],
    )
    web = Manifest(
        title="Web",
        languages=[ProgrammingLanguage.typescript],
        frameworks=[WebFramework.nextjs],
        tags=["frontend", "public"],
    )

    query = ManifestQuery(
        identifier="product-api",
        languages=ProgrammingLanguage.python,
        frameworks=WebFramework.fastapi,
        tags="backend",
    )

    assert query.filter([api, web]) == [api]
    assert query.model_dump(mode="json", by_alias=True)["where"] == {
        "manifest_id": "product-api",
        "info.languages": "python",
        "info.frameworks": "fastapi",
        "tags": "backend",
    }
    assert ManifestQuery.model_validate_json(query.model_dump_json()) == query


def test_manifest_query_filters_by_nested_field_paths() -> None:
    """ManifestQuery accepts nested mappings and Python-safe double-underscore paths."""
    api = Manifest(
        title="API",
        info=Info(owners="backend", languages=[ProgrammingLanguage.python]),
    )
    web = Manifest(
        title="Web",
        info=Info(owners="frontend"),
    )

    query = ManifestQuery(where={"info": {"owners": "backend"}, "info__languages": "python"})
    with pytest.raises(ValidationError, match="info__languages"):
        ManifestQuery.model_validate({"info__languages": ProgrammingLanguage.python})

    assert query.filter([api, web]) == [api]


def test_query_fields_validate_provider_and_language_domains() -> None:
    """Enum domains reject incompatible input, including inside collection filters."""
    with pytest.raises(ValidationError, match="deployments"):
        ManifestQuery.model_validate({"deployments": [ProgrammingLanguage.python]})
    with pytest.raises(ValidationError, match="languages"):
        ManifestQuery.model_validate({"languages": "not-a-language"})

    for field, value in (
        ("deployments", "terraform"),
        ("frameworks", "fastapi"),
        ("languages", "python"),
    ):
        with pytest.raises(ValidationError, match=field):
            ManifestQuery.model_validate({field: value})

    query = ManifestQuery(deployments=DeploymentTarget.terraform, frameworks=WebFramework.fastapi)
    assert ManifestQuery.model_validate_json(query.model_dump_json()) == query


def test_query_matches_reference_names_and_serialized_links() -> None:
    """Object and name bindings compare equally, including after JSON round-tripping."""
    forge = Forge(identifier="Tools")
    runbook = Link(title="Runbook", http_url=Url("https://example.org/runbook"))
    api = Manifest(title="API", forges=[forge], info=Info(docs=[runbook], website=[runbook]))
    worker = Manifest(title="Worker", forges=[ForgeRef(identifier="Tools")])
    assert ManifestQuery(forges=ForgeRef(identifier="Tools")).filter([api, worker]) == [api, worker]
    query = ManifestQuery(forges=forge, docs=runbook, website=[runbook])
    assert ManifestQuery.model_validate_json(query.model_dump_json()).filter([api, worker]) == [api]


def test_diagram_query_resolves_against_manifest_pool() -> None:
    """Diagram can use a query instead of an explicit manifest list."""
    web = Manifest(title="Web", languages=[ProgrammingLanguage.typescript])
    api = Manifest(title="API", languages=[ProgrammingLanguage.python])
    diagram = Diagram(
        title="Python Services", query=Diagram.Query(languages=ProgrammingLanguage.python)
    )

    data = diagram.to_dict(manifest_pool=[web, api])

    assert [manifest["name"] for manifest in data["manifests"]] == ["API"]


def test_diagram_rejects_mixed_manifest_selection_modes() -> None:
    """Diagram treats query as an alternative to explicit manifests."""
    api = Manifest(title="API", languages=[ProgrammingLanguage.python])

    with pytest.raises(ValueError, match="either manifests or query"):
        Diagram(
            title="Mixed",
            manifests=[api],
            query=ManifestQuery(languages=ProgrammingLanguage.python),
        )


@pytest.mark.parametrize("classification", list(Classification))
def test_classification_round_trips_roles_and_interfaces(classification: Classification) -> None:
    """Every role and interface remains a scalar classification in persisted JSON."""
    manifest = Manifest(title="Component", classification=classification)
    data = manifest.to_dict()

    assert data["classification"] == classification.value
    assert Manifest.model_validate(data).classification is classification


def test_interface_type_imports_alias_classification() -> None:
    """Legacy imports construct members of the unified classification enum."""
    from scryr import InterfaceType as RootInterfaceType
    from scryr.saas import InterfaceType as SaasInterfaceType
    from scryr.types import InterfaceType

    assert RootInterfaceType is SaasInterfaceType is InterfaceType is Classification
    assert (
        Manifest(title="API", classification=InterfaceType.rest).to_dict()["classification"]
        == "rest"
    )


def test_classification_preserves_defaults_and_legacy_identifiers() -> None:
    """Adding interfaces does not change stored roles or the default classification."""
    assert Manifest(title="Default").classification is Classification.public_api
    assert Classification("network_router") is Classification.network_gateway
    assert Classification.rest.value == "rest"
    assert Classification.graphql.value == "graphql"
    assert Classification.sql.value == "sql"
