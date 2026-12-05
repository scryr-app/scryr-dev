import { graphqlFetcher } from './client';
export * from './schema.generated';

import type * as Schema from './schema.generated';

import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type HealthCheckQueryVariables = Exact<{ [key: string]: never; }>;


export type HealthCheckQuery = { health: { status: string, databaseOk: boolean, databaseMessage: string } };

export type GetScryrMapsQueryVariables = Exact<{ [key: string]: never; }>;


export type GetScryrMapsQuery = { scryrMaps: Array<{ id: string, key: string, scryIdentifier: string, name: string, clerkOrgId: string, orgSlug: string | null, folderPath: string, fileName: string, gitCommitSha: string | null, updatedAt: string }> };

export type GetBlocksQueryVariables = Exact<{
  scryIdentifier?: string | null | undefined;
  sample?: string | null | undefined;
}>;


export type GetBlocksQuery = { blocks: Array<{ manifestId: string | null, name: string | null, description: string | null, version: string | null, lineNumber: number | null, consumerType: string | null, icon: string | null, languages: Array<string>, frameworks: Array<string>, deployments: Array<string>, sourceCodeUrl: string | null, connections: Array<string>, owners: string | null, tags: Array<string>, metricTools: Array<string>, cicdTool: string | null, rawJsonString: string, cards: Array<
      | { __typename: 'ArtifactsCard', type: Schema.CardType }
      | { __typename: 'DeploymentsCard', type: Schema.CardType }
      | { __typename: 'HealthCard', type: Schema.CardType, missingCollectors: Array<string>, verification: { name: string, connection: string | null, result: { passing: number, failing: number, errors: number, skipped: number, commitSha: string | null, observedAt: string, reportUrl: string | null, cases: Array<{ name: string, suite: string, status: string, durationSeconds: number | null, output: string | null }> } | null } | null, performance: { name: string, scenario: string, environment: string, result: { commitSha: string, observedAt: string, reportUrl: string | null, requestsPerSecond: number, p95Ms: number, p95LimitMs: number, errorRate: number, errorRateLimit: number } | null } | null, checks: Array<{ name: string, commitSha: string, observedAt: string, checks: Array<{ name: string, category: Schema.HealthCategory, status: Schema.HealthCheckStatus }> }> }
      | { __typename: 'InfoCard', type: Schema.CardType }
      | { __typename: 'MetricsCard', type: Schema.CardType, reports: Array<{ name: string, environment: string, windowSeconds: number, stepSeconds: number, observation: { observedAt: string, runId: string, windowStart: number, windowEnd: number, series: Array<{ name: string, unit: string, upperLimit: number | null, status: Schema.MetricStatus, points: Array<{ timestamp: number, value: number | null }> }> } | null }>, performance: { name: string, scenario: string, environment: string, result: { runId: string | null, commitSha: string, observedAt: string, reportUrl: string | null, requestsPerSecond: number, p95Ms: number, p95LimitMs: number, errorRate: number, errorRateLimit: number } | null } | null }
      | { __typename: 'RuntimeCard', type: Schema.CardType, serviceIds: Array<string>, services: Array<{ id: string, name: string, start: Array<string>, health: string, servicePort: number | null }> }
      | { __typename: 'SecretsCard', type: Schema.CardType, settings: { secretNames: Array<string>, uncollectedLayers: Array<string>, variables: Array<{ name: string, environment: string, sources: Array<{ layer: string, sourceName: string, value: string, observedAt: string }> }> } }
      | { __typename: 'VulnerabilitiesCard', type: Schema.CardType, reports: Array<{ name: string, source: string, result: { commitSha: string | null, observedAt: string, reportUrl: string | null, target: string | null, imageDigest: string | null, rawReportId: string | null, findings: Array<{ id: string, target: string, packageName: string, installedVersion: string, fixedVersion: string | null, affectedVersions: string | null, message: string | null, severity: Schema.SecuritySeverity }> } | null }> }
    >, delivery: { kind: Schema.DeliveryProvider, tasks: { collect: { limit: number, verifyAttestations: boolean }, verify: { limit: number, verifyAttestations: boolean } }, repository: { host: string, owner: string, name: string }, builds: { workflow: string, artifactNames: Array<string> }, releases: { includeDrafts: boolean, includePrereleases: boolean }, environments: Array<{ name: string, deployments: { environment: string, task: string }, runtime: { workflow: string, artifactName: string, schema: string, maxAgeSeconds: number } | null, compatibility: { workflow: string, artifactName: string, schema: string, maxAgeSeconds: number } | null, rollback: { requireArtifactAvailable: boolean, requireVerifiedProvenance: boolean, requireCompatibilityEvidence: boolean } }> } | null, deliverySnapshot: { host: string, repository: string, observedAt: string, sources: Array<{ category: Schema.DeliverySourceCategory, environment: string | null, state: Schema.DeliveryEvidenceState, message: string | null }>, builds: Array<{ id: string, attempt: number, workflow: string, name: string, commitSha: string, status: Schema.DeliveryRunStatus, conclusion: Schema.DeliveryConclusion | null, createdAt: string, updatedAt: string, url: string, jobs: Array<{ id: string, name: string, status: Schema.DeliveryRunStatus, conclusion: Schema.DeliveryConclusion | null, url: string }> }>, artifacts: Array<{ id: string, kind: Schema.DeliveryArtifactKind, name: string, digestIdentity: Schema.DeliveryDigestIdentity, digest: string | null, runId: string | null, releaseId: string | null, expired: boolean, url: string | null, provenance: Schema.DeliveryVerification }>, releases: Array<{ id: string, tag: string, name: string | null, publishedAt: string | null, draft: boolean, prerelease: boolean, url: string, assetIds: Array<string> }>, deployments: Array<{ id: string, environment: string, commitSha: string, status: Schema.DeliveryDeploymentStatus, createdAt: string, updatedAt: string, url: string | null, statuses: Array<{ status: Schema.DeliveryDeploymentStatus, createdAt: string, url: string | null }> }>, links: Array<{ schema: string, manifestId: string, environment: string, deploymentId: string, buildRunId: string, buildAttempt: number, sourceRevision: string, artifactDigest: string, releaseId: string | null, configurationRevision: string }>, runtime: Array<{ schema: string, manifestId: string, environment: string, deploymentId: string, configurationRevision: string, schemaRevision: string, observedAt: string, workloads: Array<{ name: string, artifactDigest: string, replicas: number, readyReplicas: number }> }>, compatibility: Array<{ schema: string, manifestId: string, environment: string, candidateDigest: string, currentSchemaRevision: string, currentConfigurationRevision: string, candidateConfigurationRevision: string | null, suiteRevision: string, observedAt: string, checks: Array<{ name: string, outcome: Schema.DeliveryCheckOutcome, message: string | null }> }> } | null, deliveryAssessments: Array<{ environment: string, runtimeState: Schema.DeliveryEvidenceState, runningMatchesDeployment: boolean | null, candidateDeploymentId: string | null, candidateDigest: string | null, eligibility: Schema.DeliveryEligibility, checks: Array<{ name: string, outcome: Schema.DeliveryCheckOutcome, message: string | null }> }>, docs: Array<{ siteName: string | null, httpUrl: string | null }>, website: Array<{ siteName: string | null, httpUrl: string | null }> }> };

export type ExportSecurityReportQueryVariables = Exact<{
  id: string;
}>;


export type ExportSecurityReportQuery = { rawSecurityReport: string | null };


export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}

export const HealthCheckDocument = new TypedDocumentString(`
    query HealthCheck {
  health {
    status
    databaseOk
    databaseMessage
  }
}
    `);

export const useHealthCheckQuery = <
      TData = HealthCheckQuery,
      TError = unknown
    >(
      variables?: HealthCheckQueryVariables,
      options?: Omit<UseQueryOptions<HealthCheckQuery, TError, TData>, 'queryKey'> & { queryKey?: UseQueryOptions<HealthCheckQuery, TError, TData>['queryKey'] }
    ) => {
    
    return useQuery<HealthCheckQuery, TError, TData>(
      {
    queryKey: variables === undefined ? ['HealthCheck'] : ['HealthCheck', variables],
    queryFn: graphqlFetcher<HealthCheckQuery, HealthCheckQueryVariables>(HealthCheckDocument, variables),
    ...options
  }
    )};

useHealthCheckQuery.document = HealthCheckDocument;

useHealthCheckQuery.getKey = (variables?: HealthCheckQueryVariables) => variables === undefined ? ['HealthCheck'] : ['HealthCheck', variables];

export const GetScryrMapsDocument = new TypedDocumentString(`
    query GetScryrMaps {
  scryrMaps {
    id
    key
    scryIdentifier
    name
    clerkOrgId
    orgSlug
    folderPath
    fileName
    gitCommitSha
    updatedAt
  }
}
    `);

export const useGetScryrMapsQuery = <
      TData = GetScryrMapsQuery,
      TError = unknown
    >(
      variables?: GetScryrMapsQueryVariables,
      options?: Omit<UseQueryOptions<GetScryrMapsQuery, TError, TData>, 'queryKey'> & { queryKey?: UseQueryOptions<GetScryrMapsQuery, TError, TData>['queryKey'] }
    ) => {
    
    return useQuery<GetScryrMapsQuery, TError, TData>(
      {
    queryKey: variables === undefined ? ['GetScryrMaps'] : ['GetScryrMaps', variables],
    queryFn: graphqlFetcher<GetScryrMapsQuery, GetScryrMapsQueryVariables>(GetScryrMapsDocument, variables),
    ...options
  }
    )};

useGetScryrMapsQuery.document = GetScryrMapsDocument;

useGetScryrMapsQuery.getKey = (variables?: GetScryrMapsQueryVariables) => variables === undefined ? ['GetScryrMaps'] : ['GetScryrMaps', variables];

export const GetBlocksDocument = new TypedDocumentString(`
    query GetBlocks($scryIdentifier: String, $sample: String) {
  blocks(scryIdentifier: $scryIdentifier, sample: $sample) {
    manifestId
    cards {
      __typename
      ... on InfoCard {
        type
      }
      ... on HealthCard {
        type
        missingCollectors
        verification {
          name
          connection
          result {
            cases {
              name
              suite
              status
              durationSeconds
              output
            }
            passing
            failing
            errors
            skipped
            commitSha
            observedAt
            reportUrl
          }
        }
        performance {
          name
          scenario
          environment
          result {
            commitSha
            observedAt
            reportUrl
            requestsPerSecond
            p95Ms
            p95LimitMs
            errorRate
            errorRateLimit
          }
        }
        checks {
          name
          commitSha
          observedAt
          checks {
            name
            category
            status
          }
        }
      }
      ... on VulnerabilitiesCard {
        type
        reports {
          name
          source
          result {
            commitSha
            observedAt
            reportUrl
            target
            imageDigest
            rawReportId
            findings {
              id
              target
              packageName
              installedVersion
              fixedVersion
              affectedVersions
              message
              severity
            }
          }
        }
      }
      ... on MetricsCard {
        type
        reports {
          name
          environment
          windowSeconds
          stepSeconds
          observation {
            observedAt
            runId
            windowStart
            windowEnd
            series {
              name
              unit
              upperLimit
              status
              points {
                timestamp
                value
              }
            }
          }
        }
        performance {
          name
          scenario
          environment
          result {
            runId
            commitSha
            observedAt
            reportUrl
            requestsPerSecond
            p95Ms
            p95LimitMs
            errorRate
            errorRateLimit
          }
        }
      }
      ... on SecretsCard {
        type
        settings {
          secretNames
          uncollectedLayers
          variables {
            name
            environment
            sources {
              layer
              sourceName
              value
              observedAt
            }
          }
        }
      }
      ... on ArtifactsCard {
        type
      }
      ... on DeploymentsCard {
        type
      }
      ... on RuntimeCard {
        type
        serviceIds
        services {
          id
          name
          start
          health
          servicePort
        }
      }
    }
    delivery {
      kind
      tasks {
        collect {
          limit
          verifyAttestations
        }
        verify {
          limit
          verifyAttestations
        }
      }
      repository {
        host
        owner
        name
      }
      builds {
        workflow
        artifactNames
      }
      releases {
        includeDrafts
        includePrereleases
      }
      environments {
        name
        deployments {
          environment
          task
        }
        runtime {
          workflow
          artifactName
          schema
          maxAgeSeconds
        }
        compatibility {
          workflow
          artifactName
          schema
          maxAgeSeconds
        }
        rollback {
          requireArtifactAvailable
          requireVerifiedProvenance
          requireCompatibilityEvidence
        }
      }
    }
    deliverySnapshot {
      host
      repository
      observedAt
      sources {
        category
        environment
        state
        message
      }
      builds {
        id
        attempt
        workflow
        name
        commitSha
        status
        conclusion
        createdAt
        updatedAt
        url
        jobs {
          id
          name
          status
          conclusion
          url
        }
      }
      artifacts {
        id
        kind
        name
        digestIdentity
        digest
        runId
        releaseId
        expired
        url
        provenance
      }
      releases {
        id
        tag
        name
        publishedAt
        draft
        prerelease
        url
        assetIds
      }
      deployments {
        statuses {
          status
          createdAt
          url
        }
        id
        environment
        commitSha
        status
        createdAt
        updatedAt
        url
      }
      links {
        schema
        manifestId
        environment
        deploymentId
        buildRunId
        buildAttempt
        sourceRevision
        artifactDigest
        releaseId
        configurationRevision
      }
      runtime {
        schema
        manifestId
        environment
        deploymentId
        configurationRevision
        schemaRevision
        observedAt
        workloads {
          name
          artifactDigest
          replicas
          readyReplicas
        }
      }
      compatibility {
        schema
        manifestId
        environment
        candidateDigest
        currentSchemaRevision
        currentConfigurationRevision
        candidateConfigurationRevision
        suiteRevision
        observedAt
        checks {
          name
          outcome
          message
        }
      }
    }
    deliveryAssessments {
      environment
      runtimeState
      runningMatchesDeployment
      candidateDeploymentId
      candidateDigest
      eligibility
      checks {
        name
        outcome
        message
      }
    }
    name
    description
    version
    lineNumber
    consumerType
    icon
    languages
    frameworks
    deployments
    sourceCodeUrl
    connections
    docs {
      siteName
      httpUrl
    }
    owners
    tags
    metricTools
    cicdTool
    website {
      siteName
      httpUrl
    }
    rawJsonString
  }
}
    `);

export const useGetBlocksQuery = <
      TData = GetBlocksQuery,
      TError = unknown
    >(
      variables?: GetBlocksQueryVariables,
      options?: Omit<UseQueryOptions<GetBlocksQuery, TError, TData>, 'queryKey'> & { queryKey?: UseQueryOptions<GetBlocksQuery, TError, TData>['queryKey'] }
    ) => {
    
    return useQuery<GetBlocksQuery, TError, TData>(
      {
    queryKey: variables === undefined ? ['GetBlocks'] : ['GetBlocks', variables],
    queryFn: graphqlFetcher<GetBlocksQuery, GetBlocksQueryVariables>(GetBlocksDocument, variables),
    ...options
  }
    )};

useGetBlocksQuery.document = GetBlocksDocument;

useGetBlocksQuery.getKey = (variables?: GetBlocksQueryVariables) => variables === undefined ? ['GetBlocks'] : ['GetBlocks', variables];

export const ExportSecurityReportDocument = new TypedDocumentString(`
    query ExportSecurityReport($id: String!) {
  rawSecurityReport(id: $id)
}
    `);

export const useExportSecurityReportQuery = <
      TData = ExportSecurityReportQuery,
      TError = unknown
    >(
      variables: ExportSecurityReportQueryVariables,
      options?: Omit<UseQueryOptions<ExportSecurityReportQuery, TError, TData>, 'queryKey'> & { queryKey?: UseQueryOptions<ExportSecurityReportQuery, TError, TData>['queryKey'] }
    ) => {
    
    return useQuery<ExportSecurityReportQuery, TError, TData>(
      {
    queryKey: ['ExportSecurityReport', variables],
    queryFn: graphqlFetcher<ExportSecurityReportQuery, ExportSecurityReportQueryVariables>(ExportSecurityReportDocument, variables),
    ...options
  }
    )};

useExportSecurityReportQuery.document = ExportSecurityReportDocument;

useExportSecurityReportQuery.getKey = (variables: ExportSecurityReportQueryVariables) => ['ExportSecurityReport', variables];
