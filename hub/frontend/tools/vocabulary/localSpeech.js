// Optional, loopback-only development bridge to the same TinyASR model used by Japanese.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

export function localSpeech(dir) {
  if (!dir) return;
  const exe = join(dir, process.platform === 'win32' ? 'hermes-asr.exe' : 'hermes-asr');
  const model = join(dir, 'ja.tzf'), vad = join(dir, 'silero_vad.onnx');
  if (![exe,model,vad].every(path => existsSync(path))) throw Error('Missing TinyASR files in KAI_ASR_DIRECTORY');
  let busy = false;
  return {
    name: 'local-japanese-speech', apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/japanese/local-speech', async (req,res) => {
        const done = (status,text='') => {
          res.writeHead(status, { 'Content-Type':'application/json' });
          res.end(JSON.stringify({text}));
        };
        if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
          || !/^localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(req.headers.host)
          || req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) return done(403);
        if (req.method === 'GET') return done(200,'ready');
        if (req.method !== 'POST' || req.headers['content-type'] !== 'audio/wav') return done(400);
        if (busy) return done(429);
        busy = true;
        try {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 960044) return done(413);
            chunks.push(chunk);
          }
          const wav = Buffer.concat(chunks);
          if (wav.length <= 44 || wav.toString('ascii',0,4) !== 'RIFF' || wav.readUInt32LE(24) !== 16000 ||
              wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16 || wav.toString('ascii',36,40) !== 'data') return done(400);
          const text = await new Promise((resolve,reject)=>{
            const p = spawn(exe,['transcribe','--model',model,'--vad',vad,'--language','ja-Hira','--threads','2'],
              { windowsHide:true, timeout:20000, stdio:['pipe','pipe','ignore'] });
            p.on('error',reject);
            p.stdin.on('error',reject);
            let output='';
            p.stdout.setEncoding('utf8').on('data',s=>{output+=s;});
            p.on('close',code=>{
              if (code) return reject(Error('ASR'));
              try { resolve(JSON.parse(output).text); } catch(e) { reject(e); }
            });
            p.stdin.end(wav.subarray(44));
          });
          done(200,text);
        } catch { done(503); } finally { busy = false; }
      });
    },
  };
}
