import path from "node:path";

import picomatch from "picomatch";

import type { TaskDefinition, TaskGraph, TaskNode, Workspace, WorkspacePackage } from "./types.ts";

export function taskId(pkg: WorkspacePackage, taskName: string): string {
  return `${pkg.name}#${taskName}`;
}

function currentPackage(workspace: Workspace, cwd: string): WorkspacePackage {
  const resolved = path.resolve(cwd);
  const candidates = workspace.packages
    .filter((pkg) => resolved === pkg.dir || resolved.startsWith(`${pkg.dir}${path.sep}`))
    .sort((a, b) => b.dir.length - a.dir.length);
  return candidates[0] ?? workspace.packages[0]!;
}

function matchesFilters(pkg: WorkspacePackage, filters: string[]): boolean {
  if (filters.length === 0) {
    return true;
  }
  return filters.some((filter) => picomatch(filter)(pkg.name) || picomatch(filter)(pkg.dir));
}

function parseRequestedTask(
  specifier: string,
  workspace: Workspace,
  fallbackPackage: WorkspacePackage,
): { pkg: WorkspacePackage; taskName: string } {
  const hashIndex = specifier.lastIndexOf("#");
  if (hashIndex < 0) {
    return { pkg: fallbackPackage, taskName: specifier };
  }
  const packageName = specifier.slice(0, hashIndex);
  const taskName = specifier.slice(hashIndex + 1);
  const pkg = workspace.byName.get(packageName);
  if (!pkg) {
    throw new Error(`Unknown workspace package: ${packageName}`);
  }
  return { pkg, taskName };
}

function resolveDependency(
  dependency: string,
  pkg: WorkspacePackage,
  workspace: Workspace,
): Array<{ pkg: WorkspacePackage; taskName: string }> {
  if (dependency.startsWith("^")) {
    const taskName = dependency.slice(1);
    return pkg.workspaceDependencies
      .map((name) => workspace.byName.get(name))
      .filter((candidate): candidate is WorkspacePackage => Boolean(candidate))
      .filter((candidate) => Boolean(candidate.tasks[taskName]))
      .map((candidate) => ({ pkg: candidate, taskName }));
  }

  const hashIndex = dependency.lastIndexOf("#");
  if (hashIndex >= 0) {
    const packageName = dependency.slice(0, hashIndex);
    const taskName = dependency.slice(hashIndex + 1);
    const target = workspace.byName.get(packageName);
    if (!target) {
      throw new Error(`Unknown dependency package: ${packageName}`);
    }
    return [{ pkg: target, taskName }];
  }
  return [{ pkg, taskName: dependency }];
}

function requireDefinition(pkg: WorkspacePackage, taskName: string): TaskDefinition {
  const definition = pkg.tasks[taskName];
  if (!definition) {
    throw new Error(`Task "${taskName}" does not exist in package "${pkg.name}"`);
  }
  return definition;
}

export function createTaskGraph(
  workspace: Workspace,
  taskNames: string[],
  options: { cwd?: string; recursive?: boolean; filters?: string[] } = {},
): TaskGraph {
  if (taskNames.length === 0) {
    throw new Error("At least one task name is required");
  }

  const cwd = options.cwd ?? process.cwd();
  const selectedPackage = currentPackage(workspace, cwd);
  const filters = options.filters ?? [];
  const roots: string[] = [];
  const nodes = new Map<string, TaskNode>();

  const visit = (pkg: WorkspacePackage, taskName: string, ancestry: string[]): string => {
    const id = taskId(pkg, taskName);
    if (ancestry.includes(id)) {
      throw new Error(`Task dependency cycle: ${[...ancestry, id].join(" -> ")}`);
    }
    if (nodes.has(id)) {
      return id;
    }

    const definition = requireDefinition(pkg, taskName);
    const node: TaskNode = { id, package: pkg, taskName, definition, dependencies: [] };
    nodes.set(id, node);
    for (const dependency of definition.dependsOn ?? []) {
      for (const target of resolveDependency(dependency, pkg, workspace)) {
        node.dependencies.push(visit(target.pkg, target.taskName, [...ancestry, id]));
      }
    }
    return id;
  };

  for (const taskName of taskNames) {
    if (options.recursive && !taskName.includes("#")) {
      for (const pkg of workspace.packages) {
        if (pkg.tasks[taskName] && matchesFilters(pkg, filters)) {
          roots.push(visit(pkg, taskName, []));
        }
      }
      continue;
    }
    const requested = parseRequestedTask(taskName, workspace, selectedPackage);
    if (matchesFilters(requested.pkg, filters)) {
      roots.push(visit(requested.pkg, requested.taskName, []));
    }
  }

  if (roots.length === 0) {
    throw new Error("No tasks matched the request");
  }
  return { workspace, nodes, roots: [...new Set(roots)] };
}
