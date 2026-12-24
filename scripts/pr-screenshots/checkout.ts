// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** A directory that holds the files of one commit, with its dependencies installed. */
export interface ICheckout {
  directory: string;
  /** The commit, with `-dirty` after it when the directory has uncommitted changes. */
  commit: string;
}

function runCommand(command: string, args: string[], cwd: string): string {
  try {
    return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`${command} ${args.join(' ')} failed in ${cwd}:\n${stdout ?? ''}${stderr ?? ''}`, {
      cause: error,
    });
  }
}

/** Describes the working tree that the tool runs in, which is the "after" side. */
export function workingTreeCheckout(repositoryDir: string): ICheckout {
  const commit = runCommand('git', ['rev-parse', 'HEAD'], repositoryDir);
  // The option overrides a `status.showUntrackedFiles=no` of the user, which hides untracked files.
  const status = runCommand('git', ['status', '--porcelain', '--untracked-files=normal'], repositoryDir);
  const isDirty = status !== '';
  return { directory: repositoryDir, commit: isDirty ? `${commit}-dirty` : commit };
}

/**
 * Returns the commit of the "before" side: the commit at which HEAD left `baseRef`. The tip of
 * `baseRef` would add to the pair the changes that the base branch got after that commit.
 */
export function baseCommit(repositoryDir: string, baseRef: string): string {
  try {
    runCommand('git', ['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`], repositoryDir);
  } catch (error) {
    throw new Error(`--base ${baseRef} does not name a commit of this repository`, { cause: error });
  }
  try {
    return runCommand('git', ['merge-base', baseRef, 'HEAD'], repositoryDir);
  } catch (error) {
    throw new Error(`--base ${baseRef} has no commit in common with HEAD`, { cause: error });
  }
}

/** Removes the worktree of addBaseCheckout(), and does nothing when it is removed already. */
export function removeBaseCheckout(repositoryDir: string, base: ICheckout): void {
  if (existsSync(base.directory)) {
    runCommand('git', ['worktree', 'remove', '--force', base.directory], repositoryDir);
  }
}

/**
 * Checks baseCommit() out, detached, in a new worktree under the temporary directory of the
 * operating system, and installs its dependencies there. The working tree of the caller stays
 * on its branch, with its uncommitted changes. The worktree is removed when the process exits,
 * if removeBaseCheckout() has not removed it by then.
 */
export function addBaseCheckout(repositoryDir: string, baseRef: string): ICheckout {
  const commit = baseCommit(repositoryDir, baseRef);
  const base = { directory: mkdtempSync(path.join(tmpdir(), 'pr-screenshots-')), commit };
  try {
    runCommand('git', ['worktree', 'add', '--detach', base.directory, commit], repositoryDir);
  } catch (error) {
    rmSync(base.directory, { recursive: true });
    // A `post-checkout` hook can fail the command after git has registered the worktree.
    execFileSync('git', ['worktree', 'prune'], { cwd: repositoryDir, stdio: 'ignore' });
    throw error;
  }
  // The dev server prepends its exit listener after this one, so Node runs it first and the
  // server stops before the worktree is removed.
  process.prependListener('exit', () => removeBaseCheckout(repositoryDir, base));
  runCommand('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], base.directory);
  return base;
}
