"""Static server for dist-mock with the production CSP (plus the v2 additions) to catch CSP violations.
Usage: python3 scripts/serve_csp.py [dir] [port]"""
import http.server, os, sys
ROOT = sys.argv[1] if len(sys.argv) > 1 else 'dist-mock'
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 4173
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
       "font-src 'self' https://fonts.gstatic.com data:; "
       "img-src 'self' data: blob: https://dyf-app-339713022428.s3.amazonaws.com https://dyf-app-339713022428.s3.us-east-1.amazonaws.com https://maps.geo.us-east-1.amazonaws.com; "
       "connect-src 'self' https://cognito-idp.us-east-1.amazonaws.com https://cognito-identity.us-east-1.amazonaws.com https://dyf-app-339713022428.s3.amazonaws.com https://dyf-app-339713022428.s3.us-east-1.amazonaws.com https://maps.geo.us-east-1.amazonaws.com; "
       "worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; "
       "form-action 'self' https://dyf-app-339713022428.s3.amazonaws.com https://dyf-app-339713022428.s3.us-east-1.amazonaws.com; object-src 'none'")
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json'}
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def end_headers(self):
        self.send_header('Content-Security-Policy', CSP); super().end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
