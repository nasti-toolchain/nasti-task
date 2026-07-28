import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { glob } from "tinyglobby";
import { parse as parseYaml } from "yaml";

import { loadTaskConfig, readManifest, resolveTasks } from "./config.ts";
import type { PackageManifest, Workspace, WorkspacePackage } from "./types.ts";

function workspacePatterns(manifest: PackageManifest): string[] {
  if (Array.isArray(manifest.workspaces)) {
    return manifest.workspaces;
  }
  return manifest.workspaces?.packages ?? [];
}

async function isWorkspaceRoot(dir: string): Promise<boolean> {
  if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    return true;
  }
  const manifest = await readManifest(dir);
  return workspacePatterns(manifest).length > 0;
}

export async function findWorkspaceRoot(start = process.cwd()): Promise<string> {
  let current = path.resolve(start);
  let nearestPackage: string | undefined;
  while (true) {
    if (!nearestPackage && existsSync(path.join(current, "package.json"))) {
      nearestPackage = current;
    }
    if (await isWorkspaceRoot(current)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return nearestPackage ?? path.resolve(start);
    }
    current = parent;
  }
}

async function readWorkspacePatterns(root: string, manifest: PackageManifest): Promise<string[]> {
  const pnpmFile = path.join(root, "pnpm-workspace.yaml");
  if (existsSync(pnpmFile)) {
    const parsed = parseYaml(await readFile(pnpmFile, "utf8")) as { packages?: string[] } | null;
    if (parsed?.packages) {
      return parsed.packages;
    }
  }
  return workspacePatterns(manifest);
}

function dependencyNames(manifest: PackageManifest, workspaceNames: Set<string>): string[] {
  const declared = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.optionalDependencies,
    ...manifest.peerDependencies,
  };
  return Object.keys(declared).filter((name) => workspaceNames.has(name));
}

export async function loadWorkspace(start = process.cwd()): Promise<Workspace> {
  const root = await findWorkspaceRoot(start);
  const rootManifest = await readManifest(root);
  const patterns = await readWorkspacePatterns(root, rootManifest);
  const manifestFiles = patterns.length
    ? await glob(
        patterns.map((pattern) => `${pattern.replace(/\/$/, "")}/package.json`),
        {
          cwd: root,
          absolute: true,
          ignore: ["**/node_modules/**"],
        },
      )
    : [];

  const dirs = [root, ...manifestFiles.map((file) => path.dirname(file))];
  const uniqueDirs = [...new Set(dirs.map((dir) => path.resolve(dir)))];
  const provisional: Array<Omit<WorkspacePackage, "workspaceDependencies">> = [];

  for (const dir of uniqueDirs) {
    const manifest = await readManifest(dir);
    const fallbackName =
      path.relative(root, dir) === "" ? path.basename(root) : path.relative(root, dir);
    const config = await loadTaskConfig(dir);
    provisional.push({
      name: manifest.name ?? fallbackName,
      dir,
      manifest,
      config,
      tasks: resolveTasks(manifest, config),
    });
  }

  const names = new Set(provisional.map((pkg) => pkg.name));
  const packages: WorkspacePackage[] = provisional.map((pkg) => ({
    ...pkg,
    workspaceDependencies: dependencyNames(pkg.manifest, names),
  }));
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  return { root, packages, byName };
}
