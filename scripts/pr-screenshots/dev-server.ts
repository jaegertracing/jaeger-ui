// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

import type { ICheckout } from './checkout.ts';

export interface IDevServer {
  /** For example `http://localhost:51873`. */
  origin: string;
  stop(): Promise<void>;
}

const START_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 5_000;

async function freePort(): Promise<number> {
  const server = createServer().listen(0, 'localhost');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, 'close');
  return port;
}

/**
 * Starts the Vite dev server of a checkout on a free port with `pnpm start --port <port>`,
 * and returns when the server answers. The server is stopped when the process exits, if stop()
 * has not stopped it by then.
 */
export async function startDevServer(checkout: ICheckout): Promise<IDevServer> {
  const origin = `http://localhost:${await freePort()}`;
  // The server is the leader of a process group of its own, because `pnpm start` runs Vite as
  // a grandchild, which a signal to the child alone does not reach.
  const server = spawn('pnpm', ['start', '--port', new URL(origin).port, '--strictPort'], {
    cwd: checkout.directory,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.on('data', data => (output += data));
  server.stderr.on('data', data => (output += data));
  const serverExit = once(server, 'exit');
  let hasExited = false;
  serverExit.then(() => (hasExited = true));
  const killServerProcessGroup = () => {
    process.off('exit', killServerProcessGroup);
    try {
      process.kill(-server.pid!, 'SIGKILL');
    } catch {
      // The process group is gone already.
    }
  };
  process.prependListener('exit', killServerProcessGroup);

  const deadline = Date.now() + START_TIMEOUT_MS;
  for (;;) {
    // The time limit of one request keeps a connection that is never answered from using up
    // the whole START_TIMEOUT_MS.
    const answer = await fetch(origin, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).then(
      response => `status ${response.status}`,
      (error: Error) => error.message
    );
    if (answer === 'status 200') break;
    if (hasExited || Date.now() > deadline) {
      killServerProcessGroup();
      const reason = hasExited ? 'exited' : `did not answer in ${START_TIMEOUT_MS / 1000} s`;
      throw new Error(
        `the dev server of ${checkout.directory} ${reason} (last answer of ${origin}: ${answer}):\n${output}`
      );
    }
    await delay(250);
  }

  return {
    origin,
    async stop() {
      killServerProcessGroup();
      await serverExit;
    },
  };
}
