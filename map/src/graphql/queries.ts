/**
 * GraphQL queries and TypeScript types for the Scryr application
 */

import type { Link } from "./schema.generated";

// TypeScript types matching the GraphQL schema
export interface ScryrComponent {
	name?: string;
	description?: string;
	version?: string;
	icon?: string;
	languages: string[];
	frameworks: string[];
	deployments: string[];
	metricTools: string[];
	sourceCodeUrl?: string;
	connections: string[];
	docs: Link[];
	website: Link[];
	rawJsonString: string;
}

export interface MernComponentQueryResult {
	mernComponent: ScryrComponent;
}

export interface HealthCheckQueryResult {
	health: string;
}

// GraphQL query strings
export const GET_MERN_COMPONENT_QUERY = `
  query GetMernComponent {
    mernComponent {
      name
      description
      version
      icon
      languages
      frameworks
      deployments
      metricTools
      sourceCodeUrl
      connections
      docs {
        siteName
        httpUrl
      }
      website {
        siteName
        httpUrl
      }
      rawJsonString
    }
  }
`;

export const HEALTH_CHECK_QUERY = `
  query HealthCheck {
    health
  }
`;
