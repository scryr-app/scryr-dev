export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /**
   * Implement the DateTime<Utc> scalar
   *
   * The input/output is a string in RFC3339 format.
   */
  DateTime: { input: string; output: string; }
  /** A scalar that can represent any JSON value. */
  JSON: { input: unknown; output: unknown; }
  /**
   * A UUID is a unique 128-bit number, stored as 16 octets. UUIDs are parsed as
   * Strings within GraphQL. UUIDs are used to assign unique identifiers to
   * entities without requiring a central allocating authority.
   *
   * # References
   *
   * * [Wikipedia: Universally Unique Identifier](http://en.wikipedia.org/wiki/Universally_unique_identifier)
   * * [RFC4122: A Universally Unique Identifier (UUID) URN Namespace](http://tools.ietf.org/html/rfc4122)
   */
  UUID: { input: unknown; output: unknown; }
};

/** Typed `ActionsBuildSource` record. */
export type ActionsBuildSource = {
  __typename?: 'ActionsBuildSource';
  /** Selected Actions artifact names; empty selects all. */
  artifactNames: Array<Scalars['String']['output']>;
  /** Workflow path or numeric identifier. */
  workflow: Scalars['String']['output'];
};

/** Typed `ActionsReportSource` record. */
export type ActionsReportSource = {
  __typename?: 'ActionsReportSource';
  /** Artifact containing the report JSON. */
  artifactName: Scalars['String']['output'];
  /** Maximum evidence age in seconds. */
  maxAgeSeconds: Scalars['Int']['output'];
  /** Expected versioned report schema. */
  schema: Scalars['String']['output'];
  /** Trusted reporting workflow path. */
  workflow: Scalars['String']['output'];
};

/** Logical kind for a generated artifact persisted to storage. */
export enum ArtifactKind {
  /** Generated schema or type-definition output. */
  Schema = 'schema',
  /** Generated instance/value output. */
  Value = 'value'
}

/** Artifact card backed by the block's delivery configuration and snapshot. */
export type ArtifactsCard = {
  __typename?: 'ArtifactsCard';
  /** Category shared by the map's selectors. */
  type: CardType;
};

export type Block = {
  __typename?: 'Block';
  /**
   * Cards explicitly selected by the manifest or inferred from legacy sections.
   * # Errors
   * Rejects malformed card declarations and observations.
   */
  cards: Array<Card>;
  /** CI/CD pipeline platform (`github_actions`, `jenkins`, `circleci`, etc.). */
  cicdTool?: Maybe<Scalars['String']['output']>;
  /** Typed relationships and descriptions for the block's connections. */
  connectionDetails: Array<BlockConnection>;
  /** Named connections to other components in the graph. */
  connections: Array<Scalars['String']['output']>;
  /** Service classification (e.g. `public_api`, `worker`, `database`). */
  consumerType?: Maybe<Scalars['String']['output']>;
  /**
   * Declarative GitHub delivery sources, without credentials or network access.
   * # Errors
   * Rejects an invalid persisted configuration.
   */
  delivery?: Maybe<GitHubDelivery>;
  /**
   * Freshness and rollback eligibility evaluated at query time.
   * # Errors
   * Rejects malformed configuration or evidence.
   */
  deliveryAssessments: Array<DeliveryAssessment>;
  /**
   * Latest organization-scoped delivery observation attached by the server.
   * # Errors
   * Rejects malformed persisted evidence.
   */
  deliverySnapshot?: Maybe<DeliverySnapshot>;
  /** Hosting targets and Infrastructure as Code tools used for deployment. */
  deployments: Array<Scalars['String']['output']>;
  /** Short description of the component. */
  description?: Maybe<Scalars['String']['output']>;
  /** Documentation links with display name and URL. */
  docs: Array<Link>;
  /** Web frameworks in use. */
  frameworks: Array<Scalars['String']['output']>;
  /** Recent GitHub workflow runs and their observed status history. */
  githubActions?: Maybe<Scalars['JSON']['output']>;
  /** Emoji or small icon string for the component. */
  icon?: Maybe<Scalars['String']['output']>;
  /** Programming languages used by the component. */
  languages: Array<Scalars['String']['output']>;
  /** 1-based line number of the manifest assignment in the source file. */
  lineNumber?: Maybe<Scalars['Int']['output']>;
  /** Stable Manifest identity used to attach operational history. */
  manifestId?: Maybe<Scalars['String']['output']>;
  /** Monitoring, tracing, and log aggregation tools. */
  metricTools: Array<Scalars['String']['output']>;
  /** Display name for the component (used as the block label). */
  name?: Maybe<Scalars['String']['output']>;
  /** Owners responsible for this service. */
  owners?: Maybe<Scalars['String']['output']>;
  /**
   * Declared load test and its organization-scoped observation.
   * # Errors
   * Rejects malformed performance data.
   */
  performance?: Maybe<PerformanceResult>;
  /** Returns the raw JSON as a string for debugging. */
  rawJsonString: Scalars['String']['output'];
  /**
   * Declared vulnerability scan and its organization-scoped observation.
   * # Errors
   * Rejects malformed security data.
   */
  security?: Maybe<SecurityResult>;
  /** Repository or source URL (also used by `GithubCard`). */
  sourceCodeUrl?: Maybe<Scalars['String']['output']>;
  /** Arbitrary tags for categorization and filtering. */
  tags: Array<Scalars['String']['output']>;
  /**
   * First declared `JUnit` collector and its observation for the diagram commit.
   * # Errors
   * Rejects malformed verification data.
   */
  verification?: Maybe<VerificationResult>;
  /** Semver-like version string (e.g. "1.2.3"). */
  version?: Maybe<Scalars['String']['output']>;
  /** Website links with display name and URL. */
  website: Array<Link>;
};

/** A declared relationship to another block or to a child diagram. */
export type BlockConnection = {
  __typename?: 'BlockConnection';
  /** Markdown explaining what the connection does. */
  description?: Maybe<Scalars['String']['output']>;
  /** How the declaring block interacts with the target. */
  kind?: Maybe<ConnectionType>;
  /** A block name, or a diagram identifier for a child diagram connection. */
  target: Scalars['String']['output'];
};

/** One typed card exposed by a block. */
export type Card = ArtifactsCard | DeploymentsCard | HealthCard | InfoCard | MetricsCard | RuntimeCard | SecretsCard | VulnerabilitiesCard;

/** Presentation and evidence category selected by a manifest. */
export enum CardType {
  /** Build outputs and provenance. */
  Artifacts = 'ARTIFACTS',
  /** Reported deployments and observed runtime identity. */
  Deployments = 'DEPLOYMENTS',
  /** Lint, type-check, test, and performance evidence. */
  Health = 'HEALTH',
  /** Static description, technology, and links. */
  Info = 'INFO',
  /** Performance metrics and load-test observations. */
  Metrics = 'METRICS',
  /** Live service status and controls on the local machine. */
  Runtime = 'RUNTIME',
  /** Availability of required secret names. */
  Secrets = 'SECRETS',
  /** Dependency or image vulnerabilities. */
  Vulnerabilities = 'VULNERABILITIES'
}

/** Event in a collector run's lifecycle. */
export enum CollectorActivityPhase {
  /** Close the lease after success or failure. */
  Finished = 'FINISHED',
  /** Extend a lease while its collector keeps running. */
  Heartbeat = 'HEARTBEAT',
  /** Open the lease before calling the collector. */
  Started = 'STARTED'
}

/** How a block relates to the target of a connection. */
export enum ConnectionType {
  /** API or RPC call. */
  Calls = 'CALLS',
  /** Opens a child diagram that details the declaring block. */
  ContainsDiagram = 'CONTAINS_DIAGRAM',
  /** Build or runtime dependency. */
  DependsOn = 'DEPENDS_ON',
  /** Publishes events to a topic or queue. */
  PublishesTo = 'PUBLISHES_TO',
  /** Polls, fetches, or reads data. */
  PullsFrom = 'PULLS_FROM',
  /** Writes data or sends a webhook. */
  PushesTo = 'PUSHES_TO',
  /** Copies state to a replica. */
  ReplicatesTo = 'REPLICATES_TO',
  /** Receives events from a topic or stream. */
  SubscribesTo = 'SUBSCRIBES_TO',
  /** Synchronizes in both directions. */
  SyncsWith = 'SYNCS_WITH'
}

/** Typed `DeliveryArtifact` record. */
export type DeliveryArtifact = {
  __typename?: 'DeliveryArtifact';
  /** Whether the recorded checksum identifies a packaging archive. */
  archive: Scalars['Boolean']['output'];
  /** Digest of this artifact, distinct from contained files. */
  digest?: Maybe<Scalars['String']['output']>;
  /** Resolved identity of the recorded checksum. */
  digestIdentity: DeliveryDigestIdentity;
  /** Provider reports artifact expired. */
  expired: Scalars['Boolean']['output'];
  /** Provider artifact/asset identity. */
  id: Scalars['String']['output'];
  /** Artifact storage kind. */
  kind: DeliveryArtifactKind;
  /** Artifact display name. */
  name: Scalars['String']['output'];
  /** Verified cryptographic provenance, never inferred from build success. */
  provenance: DeliveryVerification;
  /** Owning GitHub release when provided. */
  releaseId?: Maybe<Scalars['String']['output']>;
  /** Producing workflow run when provided. */
  runId?: Maybe<Scalars['String']['output']>;
  /** Artifact reference URL. */
  url?: Maybe<Scalars['String']['output']>;
};

/** Values for `DeliveryArtifactKind`. */
export enum DeliveryArtifactKind {
  /** Actions artifact. */
  ActionsArtifact = 'ACTIONS_ARTIFACT',
  /** Oci image. */
  OciImage = 'OCI_IMAGE',
  /** Release asset. */
  ReleaseAsset = 'RELEASE_ASSET'
}

/** Typed `DeliveryAssessment` record. */
export type DeliveryAssessment = {
  __typename?: 'DeliveryAssessment';
  /** Previous successful deployment candidate. */
  candidateDeploymentId?: Maybe<Scalars['String']['output']>;
  /** Explicit candidate artifact digest. */
  candidateDigest?: Maybe<Scalars['String']['output']>;
  /** Assessment checks with explicit unknown outcomes. */
  checks: Array<DeliveryCompatibilityCheck>;
  /** Whether configured checks establish rollback eligibility. */
  eligibility: DeliveryEligibility;
  /** Configured environment name. */
  environment: Scalars['String']['output'];
  /** Whether every observed workload matches the deployment link. */
  runningMatchesDeployment?: Maybe<Scalars['Boolean']['output']>;
  /** Freshness and availability of runtime evidence. */
  runtimeState: DeliveryEvidenceState;
};

/** Typed `DeliveryBuild` record. */
export type DeliveryBuild = {
  __typename?: 'DeliveryBuild';
  /** Workflow attempt number. */
  attempt: Scalars['Int']['output'];
  /** Workflow head commit, not inferred artifact provenance. */
  commitSha: Scalars['String']['output'];
  /** Completed outcome. */
  conclusion?: Maybe<DeliveryConclusion>;
  /** Provider creation time. */
  createdAt: Scalars['DateTime']['output'];
  /** GitHub run ID. */
  id: Scalars['String']['output'];
  /** Jobs for this run attempt. */
  jobs: Array<DeliveryJob>;
  /** Run display name. */
  name: Scalars['String']['output'];
  /** Execution state. */
  status: DeliveryRunStatus;
  /** Provider update time. */
  updatedAt: Scalars['DateTime']['output'];
  /** Workflow run URL. */
  url: Scalars['String']['output'];
  /** Workflow path. */
  workflow: Scalars['String']['output'];
};

/** Values for `DeliveryCheckOutcome`. */
export enum DeliveryCheckOutcome {
  /** Failed. */
  Failed = 'FAILED',
  /** Passed. */
  Passed = 'PASSED',
  /** Unknown. */
  Unknown = 'UNKNOWN'
}

/** Typed `DeliveryCompatibilityCheck` record. */
export type DeliveryCompatibilityCheck = {
  __typename?: 'DeliveryCompatibilityCheck';
  /** Human-readable result detail. */
  message?: Maybe<Scalars['String']['output']>;
  /** Performed compatibility check. */
  name: Scalars['String']['output'];
  /** Check result. */
  outcome: DeliveryCheckOutcome;
};

/** Typed `DeliveryCompatibilityEvidence` record. */
export type DeliveryCompatibilityEvidence = {
  __typename?: 'DeliveryCompatibilityEvidence';
  /** Candidate configuration tested; omission only applies when current and candidate configurations match. */
  candidateConfigurationRevision?: Maybe<Scalars['String']['output']>;
  /** Exact candidate artifact tested. */
  candidateDigest: Scalars['String']['output'];
  /** Individual check outcomes. */
  checks: Array<DeliveryCompatibilityCheck>;
  /** Configuration identity against which the candidate was tested. */
  currentConfigurationRevision: Scalars['String']['output'];
  /** Schema identity against which the candidate was tested. */
  currentSchemaRevision: Scalars['String']['output'];
  /** Configured environment name. */
  environment: Scalars['String']['output'];
  /** Stable Scryr manifest identity. */
  manifestId: Scalars['String']['output'];
  /** Actual check completion time. */
  observedAt: Scalars['DateTime']['output'];
  /** Must be scryr.compatibility.v1. */
  schema: Scalars['String']['output'];
  /** Version of the checks that were executed. */
  suiteRevision: Scalars['String']['output'];
};

/** Values for `DeliveryConclusion`. */
export enum DeliveryConclusion {
  /** Action required. */
  ActionRequired = 'ACTION_REQUIRED',
  /** Cancelled. */
  Cancelled = 'CANCELLED',
  /** Failure. */
  Failure = 'FAILURE',
  /** Neutral. */
  Neutral = 'NEUTRAL',
  /** Skipped. */
  Skipped = 'SKIPPED',
  /** Stale. */
  Stale = 'STALE',
  /** Startup failure. */
  StartupFailure = 'STARTUP_FAILURE',
  /** Success. */
  Success = 'SUCCESS',
  /** Timed out. */
  TimedOut = 'TIMED_OUT',
  /** Unknown. */
  Unknown = 'UNKNOWN'
}

/** Typed `DeliveryDeployment` record. */
export type DeliveryDeployment = {
  __typename?: 'DeliveryDeployment';
  /** Requested deployment revision. */
  commitSha: Scalars['String']['output'];
  /** Deployment creation time. */
  createdAt: Scalars['DateTime']['output'];
  /** Provider environment name. */
  environment: Scalars['String']['output'];
  /** GitHub deployment ID. */
  id: Scalars['String']['output'];
  /** Latest reported status. */
  status: DeliveryDeploymentStatus;
  /** Append-only provider status history, newest first. */
  statuses: Array<DeliveryDeploymentEvent>;
  /** Latest status time. */
  updatedAt: Scalars['DateTime']['output'];
  /** Environment or deployment log URL. */
  url?: Maybe<Scalars['String']['output']>;
};

/** One GitHub deployment status event. */
export type DeliveryDeploymentEvent = {
  __typename?: 'DeliveryDeploymentEvent';
  /** Time reported by GitHub. */
  createdAt: Scalars['DateTime']['output'];
  /** Reported deployment state. */
  status: DeliveryDeploymentStatus;
  /** Environment or log URL. */
  url?: Maybe<Scalars['String']['output']>;
};

/** Values for `DeliveryDeploymentStatus`. */
export enum DeliveryDeploymentStatus {
  /** Error. */
  Error = 'ERROR',
  /** Failure. */
  Failure = 'FAILURE',
  /** Inactive. */
  Inactive = 'INACTIVE',
  /** In progress. */
  InProgress = 'IN_PROGRESS',
  /** Pending. */
  Pending = 'PENDING',
  /** Queued. */
  Queued = 'QUEUED',
  /** Success. */
  Success = 'SUCCESS',
  /** Unknown. */
  Unknown = 'UNKNOWN'
}

/** What an inventory checksum identifies for deployment and rollback assessment. */
export enum DeliveryDigestIdentity {
  /** The package containing an output. */
  Archive = 'ARCHIVE',
  /** The deployable output itself. */
  Runnable = 'RUNNABLE',
  /** Available evidence does not establish the type of content. */
  Unknown = 'UNKNOWN'
}

/** Values for `DeliveryEligibility`. */
export enum DeliveryEligibility {
  /** Blocked. */
  Blocked = 'BLOCKED',
  /** Eligible. */
  Eligible = 'ELIGIBLE',
  /** Unknown. */
  Unknown = 'UNKNOWN'
}

/** Typed `DeliveryEnvironment` record. */
export type DeliveryEnvironment = {
  __typename?: 'DeliveryEnvironment';
  /** Optional candidate compatibility evidence. */
  compatibility?: Maybe<ActionsReportSource>;
  /** Native deployment source. */
  deployments: GitHubDeploymentSource;
  /** Stable environment identity. */
  name: Scalars['String']['output'];
  /** Rollback evidence requirements. */
  rollback: DeliveryRollbackPolicy;
  /** Optional running-artifact evidence. */
  runtime?: Maybe<ActionsReportSource>;
};

/** Values for `DeliveryEvidenceState`. */
export enum DeliveryEvidenceState {
  /** Access denied. */
  AccessDenied = 'ACCESS_DENIED',
  /** Available. */
  Available = 'AVAILABLE',
  /** Error. */
  Error = 'ERROR',
  /** Missing. */
  Missing = 'MISSING',
  /** Stale. */
  Stale = 'STALE',
  /** Unsupported. */
  Unsupported = 'UNSUPPORTED'
}

/** Typed `DeliveryJob` record. */
export type DeliveryJob = {
  __typename?: 'DeliveryJob';
  /** Completed outcome. */
  conclusion?: Maybe<DeliveryConclusion>;
  /** GitHub job ID. */
  id: Scalars['String']['output'];
  /** Job display name. */
  name: Scalars['String']['output'];
  /** Execution state. */
  status: DeliveryRunStatus;
  /** Job log URL. */
  url: Scalars['String']['output'];
};

/** Typed `DeliveryLink` record. */
export type DeliveryLink = {
  __typename?: 'DeliveryLink';
  /** Deployed artifact content digest. */
  artifactDigest: Scalars['String']['output'];
  /** Producing run attempt. */
  buildAttempt: Scalars['Int']['output'];
  /** Explicit producing build run ID. */
  buildRunId: Scalars['String']['output'];
  /** Deployed configuration identity. */
  configurationRevision: Scalars['String']['output'];
  /** Explicit GitHub deployment ID. */
  deploymentId: Scalars['String']['output'];
  /** Configured environment name. */
  environment: Scalars['String']['output'];
  /** Stable Scryr manifest identity. */
  manifestId: Scalars['String']['output'];
  /** Explicit GitHub release ID. */
  releaseId?: Maybe<Scalars['String']['output']>;
  /** Must be scryr.delivery.v1. */
  schema: Scalars['String']['output'];
  /** Actual source revision reported by the build. */
  sourceRevision: Scalars['String']['output'];
};

/** Values for `DeliveryProvider`. */
export enum DeliveryProvider {
  /** Github. */
  Github = 'GITHUB'
}

/** Typed `DeliveryRelease` record. */
export type DeliveryRelease = {
  __typename?: 'DeliveryRelease';
  /** Explicit release asset identities. */
  assetIds: Array<Scalars['String']['output']>;
  /** Whether release is a draft. */
  draft: Scalars['Boolean']['output'];
  /** GitHub release ID. */
  id: Scalars['String']['output'];
  /** Display title. */
  name?: Maybe<Scalars['String']['output']>;
  /** Whether release is a prerelease. */
  prerelease: Scalars['Boolean']['output'];
  /** Publication time. */
  publishedAt?: Maybe<Scalars['DateTime']['output']>;
  /** Release tag. */
  tag: Scalars['String']['output'];
  /** Release URL. */
  url: Scalars['String']['output'];
};

/** Typed `DeliveryRollbackPolicy` record. */
export type DeliveryRollbackPolicy = {
  __typename?: 'DeliveryRollbackPolicy';
  /** Require candidate artifact availability. */
  requireArtifactAvailable: Scalars['Boolean']['output'];
  /** Require scoped compatibility evidence. */
  requireCompatibilityEvidence: Scalars['Boolean']['output'];
  /** Require candidate provenance verification. */
  requireVerifiedProvenance: Scalars['Boolean']['output'];
};

/** Values for `DeliveryRunStatus`. */
export enum DeliveryRunStatus {
  /** Completed. */
  Completed = 'COMPLETED',
  /** In progress. */
  InProgress = 'IN_PROGRESS',
  /** Pending. */
  Pending = 'PENDING',
  /** Queued. */
  Queued = 'QUEUED',
  /** Requested. */
  Requested = 'REQUESTED',
  /** Unknown. */
  Unknown = 'UNKNOWN',
  /** Waiting. */
  Waiting = 'WAITING'
}

/** Typed `DeliveryRuntimeEvidence` record. */
export type DeliveryRuntimeEvidence = {
  __typename?: 'DeliveryRuntimeEvidence';
  /** Observed configuration identity. */
  configurationRevision: Scalars['String']['output'];
  /** Deployment the probe identifies. */
  deploymentId: Scalars['String']['output'];
  /** Configured environment name. */
  environment: Scalars['String']['output'];
  /** Stable Scryr manifest identity. */
  manifestId: Scalars['String']['output'];
  /** Time of actual probe. */
  observedAt: Scalars['DateTime']['output'];
  /** Must be scryr.runtime.v1. */
  schema: Scalars['String']['output'];
  /** Observed database schema identity. */
  schemaRevision: Scalars['String']['output'];
  /** Observed workload digest distribution. */
  workloads: Array<DeliveryRuntimeWorkload>;
};

/** Typed `DeliveryRuntimeWorkload` record. */
export type DeliveryRuntimeWorkload = {
  __typename?: 'DeliveryRuntimeWorkload';
  /** Observed content digest. */
  artifactDigest: Scalars['String']['output'];
  /** Workload/container identity. */
  name: Scalars['String']['output'];
  /** Ready replicas for this digest. */
  readyReplicas: Scalars['Int']['output'];
  /** Observed replica count. */
  replicas: Scalars['Int']['output'];
};

/** Typed `DeliverySnapshot` record. */
export type DeliverySnapshot = {
  __typename?: 'DeliverySnapshot';
  /** Observed artifact inventory. */
  artifacts: Array<DeliveryArtifact>;
  /** Observed build runs. */
  builds: Array<DeliveryBuild>;
  /** Workflow-published compatibility observations. */
  compatibility: Array<DeliveryCompatibilityEvidence>;
  /** Exact declaration used by the collector; prevents reusing evidence after source changes. */
  configuration?: Maybe<GitHubDelivery>;
  /** Observed deployment history. */
  deployments: Array<DeliveryDeployment>;
  /** GitHub host. */
  host: Scalars['String']['output'];
  /** Explicit source/build/artifact/deployment links. */
  links: Array<DeliveryLink>;
  /** Collection snapshot time. */
  observedAt: Scalars['DateTime']['output'];
  /** Observed published releases. */
  releases: Array<DeliveryRelease>;
  /** Repository owner/name. */
  repository: Scalars['String']['output'];
  /** Workflow-published runtime observations. */
  runtime: Array<DeliveryRuntimeEvidence>;
  /** Collection status per source. */
  sources: Array<DeliverySourceState>;
};

/** Values for `DeliverySourceCategory`. */
export enum DeliverySourceCategory {
  /** Artifacts. */
  Artifacts = 'ARTIFACTS',
  /** Builds. */
  Builds = 'BUILDS',
  /** Compatibility. */
  Compatibility = 'COMPATIBILITY',
  /** Deployments. */
  Deployments = 'DEPLOYMENTS',
  /** Provenance. */
  Provenance = 'PROVENANCE',
  /** Releases. */
  Releases = 'RELEASES',
  /** Runtime. */
  Runtime = 'RUNTIME'
}

/** Typed `DeliverySourceState` record. */
export type DeliverySourceState = {
  __typename?: 'DeliverySourceState';
  /** Evidence category. */
  category: DeliverySourceCategory;
  /** Environment when the source is scoped. */
  environment?: Maybe<Scalars['String']['output']>;
  /** Non-sensitive diagnostic. */
  message?: Maybe<Scalars['String']['output']>;
  /** Collection result. */
  state: DeliveryEvidenceState;
};

/** Typed collection options declared inside a delivery definition. */
export type DeliveryTask = {
  __typename?: 'DeliveryTask';
  /** Maximum recent records requested from each source, between one and 100. */
  limit: Scalars['Int']['output'];
  /** Download release assets and verify their build-workflow attestations. */
  verifyAttestations: Scalars['Boolean']['output'];
};

/** Built-in delivery actions with declarative, typed options rather than shell commands. */
export type DeliveryTasks = {
  __typename?: 'DeliveryTasks';
  /** Collect native delivery records and configured workflow reports. */
  collect: DeliveryTask;
  /** Collect records and verify release-asset attestations by default. */
  verify: DeliveryTask;
};

/** Values for `DeliveryVerification`. */
export enum DeliveryVerification {
  /** Failed. */
  Failed = 'FAILED',
  /** Unknown. */
  Unknown = 'UNKNOWN',
  /** Verified. */
  Verified = 'VERIFIED'
}

/** Deployment card backed by the block's delivery snapshot and assessments. */
export type DeploymentsCard = {
  __typename?: 'DeploymentsCard';
  /** Category shared by the map's selectors. */
  type: CardType;
};

export type GeneratedManifestMutationRoot = {
  __typename?: 'GeneratedManifestMutationRoot';
  /** Record one GitHub Actions observation without rewriting a generated Manifest. */
  recordActionRun: Scalars['Boolean']['output'];
  /** Start, renew, or finish a collector run's short-lived activity lease. */
  recordCollectorActivity: Scalars['Boolean']['output'];
  /** Append a typed operational observation for the active organization. */
  recordReport: Scalars['Boolean']['output'];
  /** Save source and all its diagram artifacts with optimistic concurrency. */
  saveManifestDocument: Scalars['JSON']['output'];
  /** Upsert a generated manifest artifact into storage. */
  upsertGeneratedManifest: UpsertGeneratedManifestPayload;
};


export type GeneratedManifestMutationRootRecordActionRunArgs = {
  eventId?: InputMaybe<Scalars['String']['input']>;
  manifestId: Scalars['String']['input'];
  run: Scalars['JSON']['input'];
  source?: Scalars['String']['input'];
};


export type GeneratedManifestMutationRootRecordCollectorActivityArgs = {
  manifestId: Scalars['String']['input'];
  phase: CollectorActivityPhase;
  runId: Scalars['UUID']['input'];
};


export type GeneratedManifestMutationRootRecordReportArgs = {
  manifestId: Scalars['String']['input'];
  report: Scalars['JSON']['input'];
};


export type GeneratedManifestMutationRootSaveManifestDocumentArgs = {
  envelope: Scalars['JSON']['input'];
  identifier: Scalars['String']['input'];
  revision: Scalars['String']['input'];
};


export type GeneratedManifestMutationRootUpsertGeneratedManifestArgs = {
  input: UpsertGeneratedManifestInput;
};

/** Typed `GitHubDelivery` record. */
export type GitHubDelivery = {
  __typename?: 'GitHubDelivery';
  /** Build source selection. */
  builds: ActionsBuildSource;
  /** Configured deployment environments. */
  environments: Array<DeliveryEnvironment>;
  /** Provider discriminator. */
  kind: DeliveryProvider;
  /** Release source selection. */
  releases: GitHubReleaseSource;
  /** Repository identity. */
  repository: GitHubRepository;
  /** Named, typed collection actions; defaults preserve legacy definitions. */
  tasks: DeliveryTasks;
};

/** Typed `GitHubDeploymentSource` record. */
export type GitHubDeploymentSource = {
  __typename?: 'GitHubDeploymentSource';
  /** Exact GitHub environment name. */
  environment: Scalars['String']['output'];
  /** Deployment task filter. */
  task: Scalars['String']['output'];
};

/** Typed `GitHubReleaseSource` record. */
export type GitHubReleaseSource = {
  __typename?: 'GitHubReleaseSource';
  /** Include unpublished drafts. */
  includeDrafts: Scalars['Boolean']['output'];
  /** Include prereleases. */
  includePrereleases: Scalars['Boolean']['output'];
};

/** Typed `GitHubRepository` record. */
export type GitHubRepository = {
  __typename?: 'GitHubRepository';
  /** GitHub host, without scheme. */
  host: Scalars['String']['output'];
  /** Repository name. */
  name: Scalars['String']['output'];
  /** Repository owner. */
  owner: Scalars['String']['output'];
};

/** Verification, CI checks, and load tests. */
export type HealthCard = {
  __typename?: 'HealthCard';
  /** Latest evidence for each configured check collector. */
  checks: Array<HealthChecksObservation>;
  /** Configured check collectors without evidence for the diagram commit. */
  missingCollectors: Array<Scalars['String']['output']>;
  /** Load-test evidence. */
  performance?: Maybe<PerformanceResult>;
  /** Category shared by the map's selectors. */
  type: CardType;
  /** Unit or integration test evidence. */
  verification?: Maybe<VerificationResult>;
};

/** Category of CI check. */
export enum HealthCategory {
  /** Linter. */
  Lint = 'LINT',
  /** Test runner. */
  Test = 'TEST',
  /** Static type checker. */
  TypeCheck = 'TYPE_CHECK'
}

/** One check result, without command output. */
export type HealthCheck = {
  __typename?: 'HealthCheck';
  /** Kind of check. */
  category: HealthCategory;
  /** Stable label for the check. */
  name: Scalars['String']['output'];
  /** Outcome from the runner. */
  status: HealthCheckStatus;
};

/** Result reported by the check runner. */
export enum HealthCheckStatus {
  /** Check failed. */
  Failed = 'FAILED',
  /** Check succeeded. */
  Passed = 'PASSED',
  /** Check did not run. */
  Skipped = 'SKIPPED'
}

/** CI observation for one named collector. */
export type HealthChecksObservation = {
  __typename?: 'HealthChecksObservation';
  /** Outcomes from the check runner. */
  checks: Array<HealthCheck>;
  /** Code revision checked. */
  commitSha: Scalars['String']['output'];
  /** Name of the collector. */
  name: Scalars['String']['output'];
  /** Source observation timestamp. */
  observedAt: Scalars['String']['output'];
};

/** Health check result exposed over GraphQL and HTTP. */
export type HealthStatus = {
  __typename?: 'HealthStatus';
  /** Details about the database health check result. */
  databaseMessage: Scalars['String']['output'];
  /** Whether the database query succeeded. */
  databaseOk: Scalars['Boolean']['output'];
  /** Overall service status. */
  status: Scalars['String']['output'];
};

/** Static card backed by the block's Info fields. */
export type InfoCard = {
  __typename?: 'InfoCard';
  /** Category shared by the map's selectors. */
  type: CardType;
};

/** External reference associated with a block (e.g., repo, docs, dashboard). */
export type Link = {
  __typename?: 'Link';
  /** URL of the target resource. */
  httpUrl?: Maybe<Scalars['String']['output']>;
  /** Human-readable name for the link target. */
  siteName?: Maybe<Scalars['String']['output']>;
};

/** One service's local startup command and readiness endpoint. */
export type LocalService = {
  __typename?: 'LocalService';
  /** Local HTTP readiness URL, including the host port. */
  health: Scalars['String']['output'];
  /** Stable identifier used by the local runner. */
  id: Scalars['String']['output'];
  /** Name displayed on the Runtime card. */
  name: Scalars['String']['output'];
  /** Internal service port when it differs from the host port. */
  servicePort?: Maybe<Scalars['Int']['output']>;
  /** Foreground startup command and arguments. */
  start: Array<Scalars['String']['output']>;
};

/** A single evaluation of a metrics query. */
export type MetricPoint = {
  __typename?: 'MetricPoint';
  /** Seconds since the Unix epoch. */
  timestamp: Scalars['Float']['output'];
  /** A finite sample, or a gap. */
  value?: Maybe<Scalars['Float']['output']>;
};

/** Samples and definition of a named query within one collection window. */
export type MetricSeries = {
  __typename?: 'MetricSeries';
  /** Manifest-defined display name. */
  name: Scalars['String']['output'];
  /** Samples in increasing timestamp order. */
  points: Array<MetricPoint>;
  /** Query outcome. */
  status: MetricStatus;
  /** Manifest-defined unit of measure. */
  unit: Scalars['String']['output'];
  /** Inclusive upper limit in the configured unit. */
  upperLimit?: Maybe<Scalars['Float']['output']>;
};

/** The outcome of one configured range query. */
export enum MetricStatus {
  /** The backend returned numeric samples. */
  Available = 'AVAILABLE',
  /** The backend could not complete the query. */
  Failed = 'FAILED',
  /** The backend returned no usable samples. */
  Missing = 'MISSING'
}

/** Live and synthetic performance evidence. */
export type MetricsCard = {
  __typename?: 'MetricsCard';
  /** Load-test evidence for the selected diagram revision. */
  performance?: Maybe<PerformanceResult>;
  /** Latest window for each declared live collector. */
  reports: Array<MetricsResult>;
  /** Category shared by the map's selectors. */
  type: CardType;
};

/** Normalized evidence for a single collection. */
export type MetricsObservation = {
  __typename?: 'MetricsObservation';
  /** Capture time. */
  observedAt: Scalars['String']['output'];
  /** Stable identity for the collected window. */
  runId: Scalars['String']['output'];
  /** Collected results in configuration order. */
  series: Array<MetricSeries>;
  /** Inclusive end of the window in epoch seconds. */
  windowEnd: Scalars['Float']['output'];
  /** Inclusive start of the window in epoch seconds. */
  windowStart: Scalars['Float']['output'];
};

/** A configured live collector and the most recent matching collection. */
export type MetricsResult = {
  __typename?: 'MetricsResult';
  /** Target environment. */
  environment: Scalars['String']['output'];
  /** Collector name. */
  name: Scalars['String']['output'];
  /** Most recent matching collection, if ever collected. */
  observation?: Maybe<MetricsObservation>;
  /** Configured interval between query evaluations. */
  stepSeconds: Scalars['Int']['output'];
  /** Configured lookback in seconds. */
  windowSeconds: Scalars['Int']['output'];
};

/** Load-test results for an identified code revision. */
export type PerformanceObservation = {
  __typename?: 'PerformanceObservation';
  /** Full Git hash of the tested revision. */
  commitSha: Scalars['String']['output'];
  /** Fraction of HTTP requests that failed. */
  errorRate: Scalars['Float']['output'];
  /** Configured upper bound for the fraction of failed requests. */
  errorRateLimit: Scalars['Float']['output'];
  /** Time the test was observed. */
  observedAt: Scalars['String']['output'];
  /** Configured upper bound for the 95th percentile, in milliseconds. */
  p95LimitMs: Scalars['Float']['output'];
  /** 95th percentile of HTTP request duration, in milliseconds. */
  p95Ms: Scalars['Float']['output'];
  /** Browser-safe link to the producing CI run, when available. */
  reportUrl?: Maybe<Scalars['String']['output']>;
  /** Actual HTTP requests per second during the run. */
  requestsPerSecond: Scalars['Float']['output'];
  /** Identity of the load-test run. */
  runId?: Maybe<Scalars['String']['output']>;
};

/** A declared load-test collector and its available evidence. */
export type PerformanceResult = {
  __typename?: 'PerformanceResult';
  /** Environment targeted by the test. */
  environment: Scalars['String']['output'];
  /** Manifest collector name. */
  name: Scalars['String']['output'];
  /** Result for the diagram commit, when collected. */
  result?: Maybe<PerformanceObservation>;
  /** Customer workflow exercised by the load test. */
  scenario: Scalars['String']['output'];
};

export type QueryRoot = {
  __typename?: 'QueryRoot';
  /** Read complete workflow attempts, newest first, scoped to the active organization. */
  actionHistory: Scalars['JSON']['output'];
  /** Stable manifest IDs with collectors currently running in the active organization. */
  activeCollectorManifestIds: Array<Scalars['String']['output']>;
  /**
   * Loads and returns blocks from generated manifest artifacts in the configured database.
   * Pass `scry_identifier` to load an exact Scryr map, or `sample` for legacy lookup.
   */
  blocks: Array<Block>;
  /** Fetch configured runtime metrics once when opening a diagram. Block polling never calls this. */
  diagramMetrics: Scalars['JSON']['output'];
  health: HealthStatus;
  /** Read the selected diagram's complete source document. */
  manifestDocument: Scalars['JSON']['output'];
  /** Execute a named local declaration without persisting a diagram. */
  manifestQuery: Scalars['JSON']['output'];
  /** Download the original JSON for an immutable, organization-owned scan. */
  rawSecurityReport?: Maybe<Scalars['String']['output']>;
  /** Read operational observations for the active organization. */
  reportHistory: Scalars['JSON']['output'];
  /** Lists persisted Scryr maps available in the configured database. */
  scryrMaps: Array<ScryrMap>;
};


export type QueryRootActionHistoryArgs = {
  limit?: Scalars['Int']['input'];
  manifestId: Scalars['String']['input'];
  offset?: Scalars['Int']['input'];
};


export type QueryRootBlocksArgs = {
  sample?: InputMaybe<Scalars['String']['input']>;
  scryIdentifier?: InputMaybe<Scalars['String']['input']>;
};


export type QueryRootDiagramMetricsArgs = {
  sample?: InputMaybe<Scalars['String']['input']>;
  scryIdentifier?: InputMaybe<Scalars['String']['input']>;
};


export type QueryRootManifestDocumentArgs = {
  identifier: Scalars['String']['input'];
};


export type QueryRootManifestQueryArgs = {
  name: Scalars['String']['input'];
  source: Scalars['JSON']['input'];
};


export type QueryRootRawSecurityReportArgs = {
  id: Scalars['String']['input'];
};


export type QueryRootReportHistoryArgs = {
  limit?: Scalars['Int']['input'];
  manifestId: Scalars['String']['input'];
  offset?: Scalars['Int']['input'];
};

/** Services referenced by this block's local runtime card. */
export type RuntimeCard = {
  __typename?: 'RuntimeCard';
  /** Service IDs in declaration order, including legacy references. */
  serviceIds: Array<Scalars['String']['output']>;
  /** Service commands and ports declared in the manifest. */
  services: Array<LocalService>;
  /** Category shared by the map's selectors. */
  type: CardType;
};

/** A persisted Scryr map artifact available in storage. */
export type ScryrMap = {
  __typename?: 'ScryrMap';
  /** Clerk organization id that owns the uploaded manifest. */
  clerkOrgId: Scalars['String']['output'];
  /** Uploaded manifest file name. */
  fileName: Scalars['String']['output'];
  /** Folder path containing the uploaded manifest file. */
  folderPath: Scalars['String']['output'];
  /** Git commit SHA associated with the upload, when supplied. */
  gitCommitSha?: Maybe<Scalars['String']['output']>;
  /** Public map identifier used by the UI. */
  id: Scalars['String']['output'];
  /** Whether another diagram in this organization links to this diagram as a child. */
  isChildDiagram: Scalars['Boolean']['output'];
  /** Artifact key used by legacy sample-based lookups. */
  key: Scalars['String']['output'];
  /** Human-readable map name from the declared Diagram. */
  name: Scalars['String']['output'];
  /** Clerk organization slug cached from the uploader's active session. */
  orgSlug?: Maybe<Scalars['String']['output']>;
  /** Stable Scryr identifier, normally the top-level Diagram variable name. */
  scryIdentifier: Scalars['String']['output'];
  /** Appearance preset declared in the diagram source. */
  theme?: Maybe<Scalars['String']['output']>;
  /** Last update timestamp rendered by the database. */
  updatedAt: Scalars['String']['output'];
};

/** A secret declaration with availability from the corresponding runner. */
export type SecretRequirementStatus = {
  __typename?: 'SecretRequirementStatus';
  /** Environment that requires the secret. */
  environment: Scalars['String']['output'];
  /** Environment variable name. */
  name: Scalars['String']['output'];
  /** Time of the observation, when present. */
  observedAt?: Maybe<Scalars['String']['output']>;
  /** Observed availability or unknown. */
  status: SecretStatus;
};

/** Availability of a declared secret. */
export enum SecretStatus {
  /** Set in the checked environment. */
  Available = 'AVAILABLE',
  /** Missing in the checked environment. */
  Missing = 'MISSING',
  /** No applicable observation was found. */
  Unknown = 'UNKNOWN'
}

/** Setting card with grouped public values and names-only secrets. */
export type SecretsCard = {
  __typename?: 'SecretsCard';
  /** Declared secret names and their availability. */
  requirements: Array<SecretRequirementStatus>;
  /** Configuration evidence grouped by the server. */
  settings: SettingEvidence;
  /** Category shared by the map's selectors. */
  type: CardType;
};

/** One vulnerable package in a scanned dependency file. */
export type SecurityFinding = {
  __typename?: 'SecurityFinding';
  /** Version range reported when an installed version is unavailable. */
  affectedVersions?: Maybe<Scalars['String']['output']>;
  /** Fixed version or versions, when supplied by the provider. */
  fixedVersion?: Maybe<Scalars['String']['output']>;
  /** Vulnerability identifier from the advisory provider. */
  id: Scalars['String']['output'];
  /** Vulnerable version identified by the scanner. */
  installedVersion: Scalars['String']['output'];
  /** Finding description from the scanner or advisory. */
  message?: Maybe<Scalars['String']['output']>;
  /** Affected package name. */
  packageName: Scalars['String']['output'];
  /** Severity assigned by the advisory provider. */
  severity: SecuritySeverity;
  /** Dependency file or scan target where the package was found. */
  target: Scalars['String']['output'];
};

/** Vulnerability scan results for an identified code revision. */
export type SecurityObservation = {
  __typename?: 'SecurityObservation';
  /** Full Git hash for revision-bound scans; GitHub alert snapshots are repository-wide. */
  commitSha?: Maybe<Scalars['String']['output']>;
  /** Findings from the completed scan, possibly empty. */
  findings: Array<SecurityFinding>;
  /** Immutable scanned image identity, when known. */
  imageDigest?: Maybe<Scalars['String']['output']>;
  /** Time the scan was observed. */
  observedAt: Scalars['String']['output'];
  /** Immutable download identifier when the collector retained the original report. */
  rawReportId?: Maybe<Scalars['String']['output']>;
  /** Browser-safe link to the producing CI run, when available. */
  reportUrl?: Maybe<Scalars['String']['output']>;
  /** Scanner-reported input label, even when there were no findings. */
  target?: Maybe<Scalars['String']['output']>;
};

/** A declared security collector and its available evidence. */
export type SecurityResult = {
  __typename?: 'SecurityResult';
  /** Manifest collector name. */
  name: Scalars['String']['output'];
  /** Current revision report when available, or the newest available report. */
  result?: Maybe<SecurityObservation>;
  /** Scanner or GitHub alert stream. */
  source: Scalars['String']['output'];
};

/** Severity reported by the vulnerability scanner, ordered by priority. */
export enum SecuritySeverity {
  /** Critical severity. */
  Critical = 'CRITICAL',
  /** High severity. */
  High = 'HIGH',
  /** Low severity. */
  Low = 'LOW',
  /** Medium severity. */
  Medium = 'MEDIUM',
  /** No severity was assigned. */
  Unknown = 'UNKNOWN'
}

/** Evidence for a block's public variables and secret names. */
export type SettingEvidence = {
  __typename?: 'SettingEvidence';
  /** Unique secret names within the block. */
  secretNames: Array<Scalars['String']['output']>;
  /** Declared layers for which no reports have been collected. */
  uncollectedLayers: Array<Scalars['String']['output']>;
  /** Public variables grouped by name and target environment. */
  variables: Array<SettingVariable>;
};

/** A public value observed in one configuration layer. */
export type SettingSource = {
  __typename?: 'SettingSource';
  /** Name of the collector for the layer. */
  layer: Scalars['String']['output'];
  /** Time the source report was produced. */
  observedAt: Scalars['String']['output'];
  /** Variable name used at the source. */
  sourceName: Scalars['String']['output'];
  /** Public value observed at that layer. */
  value: Scalars['String']['output'];
};

/** One logical variable in a single environment. */
export type SettingVariable = {
  __typename?: 'SettingVariable';
  /** Target environment. */
  environment: Scalars['String']['output'];
  /** Canonical, case-sensitive name of the environment variable. */
  name: Scalars['String']['output'];
  /** Values reported by the layers defining the variable. */
  sources: Array<SettingSource>;
};

/** Input payload for upserting a generated manifest artifact. */
export type UpsertGeneratedManifestInput = {
  /** Persisted manifest artifact key. */
  artifactKey: Scalars['String']['input'];
  /** Logical artifact kind. */
  artifactKind: ArtifactKind;
  /** Full generated artifact content. */
  content: Scalars['String']['input'];
  /** Uploaded manifest file name. */
  fileName?: InputMaybe<Scalars['String']['input']>;
  /** Folder path containing the uploaded manifest file. */
  folderPath?: InputMaybe<Scalars['String']['input']>;
  /** Git commit SHA associated with the upload, when supplied by the caller. */
  gitCommitSha?: InputMaybe<Scalars['String']['input']>;
  /** Human-readable map name from the declared Diagram. */
  name?: InputMaybe<Scalars['String']['input']>;
  /** Stable Scryr identifier, normally the top-level Diagram variable name. */
  scryIdentifier?: InputMaybe<Scalars['String']['input']>;
};

/** Payload returned after upserting a generated manifest artifact. */
export type UpsertGeneratedManifestPayload = {
  __typename?: 'UpsertGeneratedManifestPayload';
  /** Persisted row identifier. */
  id: Scalars['UUID']['output'];
};

/** A runner-reported test and its outcome within a suite. */
export type VerificationCase = {
  __typename?: 'VerificationCase';
  /** Elapsed seconds when provided by the runner. */
  durationSeconds?: Maybe<Scalars['Float']['output']>;
  /** Test case title from the runner. */
  name: Scalars['String']['output'];
  /** Short runner output excerpt, when included in the `JUnit` report. */
  output?: Maybe<Scalars['String']['output']>;
  /** Source file path relative to the repository root, when known. */
  sourcePath?: Maybe<Scalars['String']['output']>;
  /** Normalized outcome: passed, failed, error, or skipped. */
  status: Scalars['String']['output'];
  /** Group or class containing this test. */
  suite: Scalars['String']['output'];
};

/** Test results and their provenance from a collected `JUnit` report. */
export type VerificationObservation = {
  __typename?: 'VerificationObservation';
  /** Individual cases when the collector provided detailed results. */
  cases: Array<VerificationCase>;
  /** Git commit tested, if supplied at collection time. */
  commitSha?: Maybe<Scalars['String']['output']>;
  /** Number of test execution errors. */
  errors: Scalars['Int']['output'];
  /** Number of assertion failures. */
  failing: Scalars['Int']['output'];
  /** Source observation time in RFC 3339 format. */
  observedAt: Scalars['String']['output'];
  /** Number of passing tests. */
  passing: Scalars['Int']['output'];
  /** Link back to the run or report, when available. */
  reportUrl?: Maybe<Scalars['String']['output']>;
  /** Number of skipped tests. */
  skipped: Scalars['Int']['output'];
};

/** One declared test collector and its observation for the diagram commit. */
export type VerificationResult = {
  __typename?: 'VerificationResult';
  /** Outgoing connection that the suite verifies, when explicitly configured. */
  connection?: Maybe<Scalars['String']['output']>;
  /** Named collector for the suite. */
  name: Scalars['String']['output'];
  /** Latest observation for the diagram commit, when collected. */
  result?: Maybe<VerificationObservation>;
};

/** Dependency or image scanning card. */
export type VulnerabilitiesCard = {
  __typename?: 'VulnerabilitiesCard';
  /** Each declared source and its latest evidence. */
  reports: Array<SecurityResult>;
  /** First declared scan, retained for existing queries. */
  security?: Maybe<SecurityResult>;
  /** Category shared by the map's selectors. */
  type: CardType;
};
