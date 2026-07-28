import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { glob } from "tinyglobby";

import type { TaskNode } from "./types.ts";

interface CacheMetadata {
  id: string;
  key: string;
  outputs: string[];
  createdAt: string;
}

function update(hash: ReturnType<typeof createHash>, value: string | Buffer): void {
  const bytes = typeof value === "string" ? Buffer.from(value) : value;
  hash.update(String(bytes.byteLength));
  hash.update(":");
  hash.update(bytes);
}

function safeRelative(value: string): string {
  return value.split(path.sep).join("/");
}

async function inputFiles(node: TaskNode): Promise<string[]> {
  const cwd = path.resolve(node.package.dir, node.definition.cwd ?? ".");
  const patterns = node.definition.inputs ?? ["package.json", "src/**/*"];
  return glob(patterns, {
    cwd,
    absolute: true,
    dot: true,
    onlyFiles: true,
    ignore: ["**/node_modules/**", "**/.git/**", "**/.nasti/**"],
  });
}

export async function computeCacheKey(
  node: TaskNode,
  dependencyKeys: string[],
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const hash = createHash("sha256");
  update(hash, node.id);
  update(hash, node.definition.command);
  update(hash, node.definition.cwd ?? ".");
  for (const key of dependencyKeys.sort()) {
    update(hash, key);
  }
  for (const name of [...(node.definition.env ?? [])].sort()) {
    update(hash, name);
    update(hash, env[name] ?? "");
  }

  const cwd = path.resolve(node.package.dir, node.definition.cwd ?? ".");
  const files = await inputFiles(node);
  for (const file of files.sort()) {
    update(hash, safeRelative(path.relative(cwd, file)));
    update(hash, await readFile(file));
  }
  return hash.digest("hex");
}

function cacheEntry(root: string, key: string): string {
  return path.join(root, ".nasti", "task-cache", key);
}

export async function restoreCache(root: string, node: TaskNode, key: string): Promise<boolean> {
  const entry = cacheEntry(root, key);
  const metadataFile = path.join(entry, "metadata.json");
  if (!existsSync(metadataFile)) {
    return false;
  }
  const metadata = JSON.parse(await readFile(metadataFile, "utf8")) as CacheMetadata;
  if (metadata.key !== key || metadata.id !== node.id) {
    return false;
  }
  const cwd = path.resolve(node.package.dir, node.definition.cwd ?? ".");
  for (const relative of metadata.outputs) {
    const source = path.join(entry, "files", relative);
    if (!existsSync(source)) {
      return false;
    }
    const destination = path.join(cwd, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(source, destination, { recursive: true, force: true });
  }
  return true;
}

export async function saveCache(root: string, node: TaskNode, key: string): Promise<void> {
  const entry = cacheEntry(root, key);
  await rm(entry, { recursive: true, force: true });
  await mkdir(path.join(entry, "files"), { recursive: true });
  const cwd = path.resolve(node.package.dir, node.definition.cwd ?? ".");
  const outputPatterns = node.definition.outputs ?? [];
  const outputPaths =
    outputPatterns.length === 0
      ? []
      : await glob(outputPatterns, {
          cwd,
          absolute: true,
          dot: true,
          onlyFiles: false,
          expandDirectories: false,
          ignore: ["**/node_modules/**", "**/.git/**", "**/.nasti/**"],
        });
  const outputs: string[] = [];
  for (const output of outputPaths.sort()) {
    if (!existsSync(output)) {
      continue;
    }
    const relative = safeRelative(path.relative(cwd, output));
    if (!relative || relative.startsWith("../")) {
      continue;
    }
    outputs.push(relative);
    const destination = path.join(entry, "files", relative);
    await mkdir(path.dirname(destination), { recursive: true });
    const info = await stat(output);
    await cp(output, destination, { recursive: info.isDirectory(), force: true });
  }
  const metadata: CacheMetadata = {
    id: node.id,
    key,
    outputs,
    createdAt: new Date().toISOString(),
  };
  await writeFile(path.join(entry, "metadata.json"), `${JSON.stringify(metadata, null, 2)}\n`);
}
