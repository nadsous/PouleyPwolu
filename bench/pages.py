"""Pages locales de bench/ab.ps1 -Local : toujours les mêmes requêtes, sans Internet.

Chaque page charge 60 images, 40 appels d'API étalés sur 10 secondes et 15 scripts de
traqueurs connus (leurs noms mènent à ce serveur : rien ne sort du PC). Écrit son port.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TRACKERS = ['doubleclick.net', 'googlesyndication.com', 'criteo.com', 'taboola.com', 'outbrain.com', 'adnxs.com', 'scorecardresearch.com',
            'amazon-adsystem.com', 'quantserve.com', 'rubiconproject.com', 'pubmatic.com', 'openx.net', 'casalemedia.com', 'teads.tv', 'adform.net']


def page(n):
    trackers = ''.join(f'<script async src="http://{t}:{PORT}/t{n}-{i}.js"></script>' for i, t in enumerate(TRACKERS))
    images = ''.join(f'<img width="20" height="20" src="/i{n}-{i}.svg">' for i in range(60))
    text = '<p>Une poule pond environ un œuf par jour au printemps.</p>' * 200
    return f'''<!doctype html><meta charset="utf-8"><title>Page {n}</title>{images}{text}{trackers}<script>
let i = 0; const t = setInterval(() => {{ fetch('/api{n}-' + i).then((r) => r.json()); if (++i === 40) clearInterval(t); }}, 250);</script>'''


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def do_GET(self):
        kind, body = 'application/json', '{"ok":true}'
        if self.path.startswith('/page'):
            kind, body = 'text/html; charset=utf-8', page(self.path[5:])
        elif self.path.startswith('/i'):
            kind, body = 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><circle r="4" cx="4" cy="4"/></svg>'
        elif self.path.startswith('/t'):
            kind, body = 'text/javascript', 'window.t = 1;'
        body = body.encode()
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 256

    def handle_error(self, request, client):
        pass  # le navigateur ferme ses connexions en s'arrêtant


server = Server(('127.0.0.1', 0), Handler)
PORT = server.server_address[1]
print(PORT, flush=True)
server.serve_forever()
