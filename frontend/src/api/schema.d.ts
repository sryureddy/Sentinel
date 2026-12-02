/**
 * Generated from the Sentinel backend OpenAPI document by scripts/generate-api.mjs.
 * Do not edit by hand: run `npm run generate:api` instead.
 */

export interface paths {
    "/api/v1/version": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Version */
        get: operations["get_version_api_v1_version_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/findings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Findings */
        get: operations["list_findings_api_v1_findings_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/findings/{finding_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Finding */
        get: operations["get_finding_api_v1_findings__finding_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Scans */
        get: operations["list_scans_api_v1_scans_get"];
        put?: never;
        /** Start Scan */
        post: operations["start_scan_api_v1_scans_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scans/{scan_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Scan Status */
        get: operations["get_scan_status_api_v1_scans__scan_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/targets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Targets */
        get: operations["list_targets_api_v1_targets_get"];
        put?: never;
        /** Register Target */
        post: operations["register_target_api_v1_targets_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/targets/{target_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Target */
        get: operations["get_target_api_v1_targets__target_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Health Check */
        get: operations["health_check_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /**
         * ExposureLevel
         * @enum {string}
         */
        ExposureLevel: "local" | "internal" | "public";
        /**
         * FindingListResponse
         * @description Paginated collection of findings.
         */
        FindingListResponse: {
            /** Items */
            items: components["schemas"]["FindingResponse"][];
            /** Total */
            total: number;
            /** Limit */
            limit: number;
            /** Offset */
            offset: number;
        };
        /**
         * FindingResponse
         * @description Public API representation of a Finding. Excludes secret material.
         */
        FindingResponse: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Secret Id
             * Format: uuid
             */
            secret_id: string;
            source: components["schemas"]["FindingSource"];
            /** Repository */
            repository: string;
            /** File Path */
            file_path: string | null;
            /** Line Number */
            line_number: number | null;
            /** Confidence */
            confidence: number;
            /** Risk Score */
            risk_score: number | null;
            severity: components["schemas"]["Severity"];
            status: components["schemas"]["FindingStatus"];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * FindingSource
         * @enum {string}
         */
        FindingSource: "git" | "kubernetes" | "cloud" | "cicd";
        /**
         * FindingStatus
         * @enum {string}
         */
        FindingStatus: "discovered" | "confirmed" | "false_positive" | "remediated";
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /**
         * RepositoryProvider
         * @description Hosting provider of a Git repository. Extend as new providers are supported.
         * @enum {string}
         */
        RepositoryProvider: "github" | "gitlab" | "bitbucket" | "generic_git";
        /**
         * RepositoryTarget
         * @description A Git repository that Sentinel can scan.
         *
         *     ``url`` may be a remote URL (https/http/ssh/git or scp-like ``git@host:org/repo``),
         *     a ``file://`` URL, or an absolute local path. Embedded credentials are rejected.
         */
        RepositoryTarget: {
            /**
             * Id
             * @description Stable identifier referenced by scan jobs/configurations
             */
            id: string;
            provider: components["schemas"]["RepositoryProvider"];
            /**
             * Url
             * @description Repository URL or local location
             */
            url: string;
            /** Default Branch */
            default_branch?: string | null;
        };
        /**
         * ScanCreateRequest
         * @description Request body for starting a scan of a registered repository target.
         */
        ScanCreateRequest: {
            /** Target Id */
            target_id: string;
            /**
             * Scanners
             * @default [
             *       "git"
             *     ]
             */
            scanners: string[];
            options?: components["schemas"]["ScanOptions"];
            /** @default internal */
            exposure: components["schemas"]["ExposureLevel"];
            /**
             * High Impact Resource
             * @default false
             */
            high_impact_resource: boolean;
        };
        /**
         * ScanExecutionStatus
         * @enum {string}
         */
        ScanExecutionStatus: "pending" | "running" | "completed" | "failed";
        /**
         * ScanListResponse
         * @description Paginated scan history, newest first.
         */
        ScanListResponse: {
            /** Items */
            items: components["schemas"]["ScanStatusResponse"][];
            /** Total */
            total: number;
            /** Limit */
            limit: number;
            /** Offset */
            offset: number;
        };
        /**
         * ScanOptions
         * @description Scan behaviours that a configuration may enable. Unknown options are rejected.
         */
        ScanOptions: {
            /**
             * Scan History
             * @description Scan the full commit history instead of only the current tree
             * @default false
             */
            scan_history: boolean;
        };
        /**
         * ScanResponse
         * @description Returned when a scan is accepted. Never echoes the repository location.
         */
        ScanResponse: {
            /**
             * Scan Id
             * Format: uuid
             */
            scan_id: string;
            /**
             * Execution Id
             * Format: uuid
             */
            execution_id: string;
            /** Target Id */
            target_id: string;
            status: components["schemas"]["ScanExecutionStatus"];
        };
        /**
         * ScanStatusResponse
         * @description Current state of a scan execution. Contains no scanner output or secret material.
         */
        ScanStatusResponse: {
            /**
             * Scan Id
             * Format: uuid
             */
            scan_id: string;
            /**
             * Execution Id
             * Format: uuid
             */
            execution_id: string;
            /** Target Id */
            target_id: string;
            status: components["schemas"]["ScanExecutionStatus"];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Started At */
            started_at: string | null;
            /** Completed At */
            completed_at: string | null;
            /** Failed At */
            failed_at: string | null;
            /** Finding Count */
            finding_count: number;
            /** Error */
            error: string | null;
        };
        /**
         * Severity
         * @enum {string}
         */
        Severity: "low" | "medium" | "high" | "critical";
        /**
         * TargetListResponse
         * @description All registered repository scan targets, ordered by ID.
         */
        TargetListResponse: {
            /** Items */
            items: components["schemas"]["RepositoryTarget"][];
        };
        /** ValidationError */
        ValidationError: {
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
            /** Input */
            input?: unknown;
            /** Context */
            ctx?: Record<string, never>;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    get_version_api_v1_version_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: string;
                    };
                };
            };
        };
    };
    list_findings_api_v1_findings_get: {
        parameters: {
            query?: {
                severity?: components["schemas"]["Severity"] | null;
                status?: components["schemas"]["FindingStatus"] | null;
                source?: components["schemas"]["FindingSource"] | null;
                repository?: string | null;
                limit?: number;
                offset?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FindingListResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_finding_api_v1_findings__finding_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                finding_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FindingResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_scans_api_v1_scans_get: {
        parameters: {
            query?: {
                target_id?: string | null;
                status?: components["schemas"]["ScanExecutionStatus"] | null;
                limit?: number;
                offset?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScanListResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    start_scan_api_v1_scans_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScanCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScanResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_scan_status_api_v1_scans__scan_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                scan_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScanStatusResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_targets_api_v1_targets_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetListResponse"];
                };
            };
        };
    };
    register_target_api_v1_targets_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RepositoryTarget"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RepositoryTarget"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_target_api_v1_targets__target_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                target_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RepositoryTarget"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    health_check_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: string;
                    };
                };
            };
        };
    };
}
