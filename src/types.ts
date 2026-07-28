export interface TaskDefinition {
  /** Shell command executed for this task. */
  command: string;
  /** Working directory relative to the package. */
  cwd?: string;
  /** Local, package-qualified, or topological task dependencies. */
  dependsOn?: string[];
  /** Cache this task. Defaults to the enclosing config value. */
  cache?: boolean;
  /** Environment variables included in the cache key. */
  env?: string[];
  /** Input globs relative to the task working directory. */
  inputs?: string[];
  /** Output globs restored on a cache hit. */
  outputs?: string[];
}

export type TaskConfigEntry = string | TaskDefinition;

export interface NastiTaskConfig {
  /** Enable caching by default. */
  cache?: boolean;
  /** Maximum tasks executed at once. */
  concurrency?: number;
  tasks?: Record<string, TaskConfigEntry>;
}

export interface PackageManifest {
  name?: string;
  scripts?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface WorkspacePackage {
  name: string;
  dir: string;
  manifest: PackageManifest;
  config: NastiTaskConfig;
  tasks: Record<string, TaskDefinition>;
  workspaceDependencies: string[];
}

export interface Workspace {
  root: string;
  packages: WorkspacePackage[];
  byName: Map<string, WorkspacePackage>;
}

export interface TaskNode {
  id: string;
  package: WorkspacePackage;
  taskName: string;
  definition: TaskDefinition;
  dependencies: string[];
}

export interface TaskGraph {
  workspace: Workspace;
  nodes: Map<string, TaskNode>;
  roots: string[];
}

export interface RunTasksOptions {
  cwd?: string;
  recursive?: boolean;
  filters?: string[];
  cache?: boolean;
  force?: boolean;
  concurrency?: number;
  dryRun?: boolean;
  env?: NodeJS.ProcessEnv;
}

export type TaskState = "cached" | "success" | "failed" | "skipped" | "dry-run";

export interface TaskResult {
  id: string;
  state: TaskState;
  durationMs: number;
  exitCode?: number;
  cacheKey?: string;
}

export interface RunSummary {
  success: boolean;
  results: TaskResult[];
  durationMs: number;
}
