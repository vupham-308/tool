import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./alpha.py', import.meta.url));

export function localAlpha() {
  const dir = resolve(process.env.KAI_ALPHA_DIRECTORY || '../../tmp/jp33');
  const python = process.env.KAI_ALPHA_PYTHON || join(dir, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  let worker;
  const queue = [];

  function synthesize(lines) {
    if (queue.length >= 12) return Promise.reject(Error('Alpha busy'));
    if (!worker) {
      worker = spawn(python, ['-X', 'utf8', script, dir], { windowsHide: true });
      const child = worker;
      const clear = () => {
        if (worker !== child) return;
        worker = undefined;
        for (const job of queue.splice(0)) job.reject(Error('Alpha offline'));
      };
      child.on('error', clear);
      child.on('close', clear);
      child.stdin.on('error', clear);
      child.stderr.pipe(process.stderr, { end: false });
      createInterface({ input: child.stdout }).on('line', line => {
        if (worker !== child) return;
        const job = queue.shift();
        if (!job) return;
        try {
          const result = JSON.parse(line);
          if (!result.audio) throw Error(result.error);
          job.resolve(result);
        } catch (error) { job.reject(error); }
      });
    }
    return new Promise((resolve, reject) => {
      queue.push({ resolve, reject });
      worker.stdin.write(JSON.stringify(lines) + '\n');
    });
  }

  return {
    name: 'local-japanese-alpha',
    configureServer(server) {
      server.httpServer?.once('close', () => worker?.kill());
      server.middlewares.use('/japanese/api/alpha', async (req,res) => {
        if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
          || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')
          || (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
          return res.writeHead(403).end();
        }
        if (!existsSync(python)) return res.writeHead(503).end();
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return res.writeHead(405).end();
        try {
          let input = '';
          for await (const chunk of req.setEncoding('utf8')) {
            input += chunk;
            if (input.length > 24000) return res.writeHead(413).end();
          }
          const lines = JSON.parse(input);
          if (!Array.isArray(lines) || !lines.length || lines.length > 160 ||
              !lines.every(line => typeof line === 'string' && line.length <= 600)) return res.writeHead(400).end();
          const { audio, timing } = await synthesize(lines);
          res.writeHead(200, { 'Content-Type': 'audio/wav', 'X-Alpha-Timing': JSON.stringify(timing) });
          res.end(Buffer.from(audio, 'base64'));
        } catch {
          if (!res.headersSent) res.writeHead(503).end();
        }
      });
    },
  };
}
