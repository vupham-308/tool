"""Internal Alpha WAV service. Spring authenticates callers before proxying."""
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading

from alpha import render

slot=threading.Lock()

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path=='/health' else 404)
        self.end_headers()

    def do_POST(self):
        if self.path!='/render':
            self.send_error(404)
            return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=32_000:
                self.send_error(413)
                return
            lines=json.loads(self.rfile.read(length))
            if not isinstance(lines,list) or not 1<=len(lines)<=160 or not all(
                isinstance(line,str) and len(line)<=600 for line in lines
            ):
                raise ValueError('Invalid lines')
        except (ValueError, UnicodeError):
            self.send_error(400)
            return
        if not slot.acquire(blocking=False):
            self.send_error(429)
            return
        try:
            output=render(lines)
            audio=base64.b64decode(output['audio'])
        except Exception:
            self.send_error(503)
            return
        finally:
            slot.release()
        self.send_response(200)
        self.send_header('Content-Type','audio/wav')
        self.send_header('X-Alpha-Timing',json.dumps(output['timing'],separators=(',',':')))
        self.send_header('Content-Length',str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)

if __name__=='__main__':
    ThreadingHTTPServer(('0.0.0.0',8090),Handler).serve_forever()
