// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addBaseCheckout, baseCommit, workingTreeCheckout } from './checkout.ts';

describe('the commits of the two sides', () => {
  let repositoryDir: string;
  let forkPoint: string;
  let head: string;

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repositoryDir, encoding: 'utf8' }).trim();
  const commit = (message: string) => {
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--allow-empty',
      '--no-verify',
      '-m',
      message
    );
    return git('rev-parse', 'HEAD');
  };

  // main: A - B, and the branch `change` leaves main at A with one commit.
  beforeAll(() => {
    repositoryDir = mkdtempSync(path.join(tmpdir(), 'checkout-test-'));
    git('init', '--initial-branch=main');
    forkPoint = commit('A');
    git('checkout', '--quiet', '-b', 'change');
    head = commit('the change');
    git('checkout', '--quiet', 'main');
    commit('B');
    git('checkout', '--quiet', 'change');
  });

  afterAll(() => rmSync(repositoryDir, { recursive: true }));

  it('baseCommit is the commit at which HEAD left the base, not the tip of the base', () => {
    expect(git('rev-parse', 'main')).not.toBe(forkPoint);
    expect(baseCommit(repositoryDir, 'main')).toBe(forkPoint);
  });

  it('baseCommit rejects a ref that names no commit', () => {
    expect(() => baseCommit(repositoryDir, 'no-such-ref')).toThrow(
      '--base no-such-ref does not name a commit of this repository'
    );
  });

  it('baseCommit rejects a base that shares no commit with HEAD', () => {
    git('checkout', '--quiet', '--orphan', 'unrelated');
    commit('C');
    git('checkout', '--quiet', 'change');
    expect(() => baseCommit(repositoryDir, 'unrelated')).toThrow(
      '--base unrelated has no commit in common with HEAD'
    );
  });

  it('workingTreeCheckout marks the commit of a tree that has uncommitted changes', () => {
    expect(workingTreeCheckout(repositoryDir)).toEqual({ directory: repositoryDir, commit: head });
    writeFileSync(path.join(repositoryDir, 'uncommitted.txt'), '');
    expect(workingTreeCheckout(repositoryDir).commit).toBe(`${head}-dirty`);
  });

  it('workingTreeCheckout counts an untracked file that the git configuration hides', () => {
    writeFileSync(path.join(repositoryDir, 'untracked.txt'), '');
    git('config', 'status.showUntrackedFiles', 'no');
    expect(git('status', '--porcelain')).toBe('');
    expect(workingTreeCheckout(repositoryDir).commit).toBe(`${head}-dirty`);
  });

  it('addBaseCheckout leaves no worktree behind when a hook fails the checkout', () => {
    const hook = path.join(repositoryDir, '.git', 'hooks', 'post-checkout');
    writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(() => addBaseCheckout(repositoryDir, 'main')).toThrow('git worktree add');
    rmSync(hook);
    expect(git('worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
  });
});
