#!/usr/bin/env python3
import json, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

USER = {"id": "local", "name": "Алексей", "email": "", "plan": "pro", "pro": True, "pro_until": "2099-12-31T00:00:00Z"}

class Handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)
    def do_OPTIONS(self):
        self._send(200, {})
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/health": return self._send(200, {"ok": True})
        if path == "/api/auth/mode": return self._send(200, {"noauth": True})
        if path == "/api/auth/me": return self._send(200, USER)
        if path == "/api/ai/quota": return self._send(200, {"enabled": False, "limit": 5, "used": 0})
        if path == "/api/app/config": return self._send(200, {"support_email": ""})
        if path.startswith("/api/auth/") and path.endswith("/start"):
            return self._send(200, {"url": "https://t.me/"})
        return self._send(200, {})
    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 0: self.rfile.read(min(n, 2000000))
        except Exception: pass
        if path == "/api/ai/chat":
            return self._send(200, {"reply": "Сервер на связи. ИИ-функции временно недоступны.", "final": "Сервер на связи. ИИ-функции временно недоступны."})
        if path == "/api/ai/action":
            return self._send(200, {"reply": "Сервер на связи.", "kind": "generative", "action": "none", "tags": []})
        if path == "/api/pro/redeem":
            return self._send(200, {"ok": False, "message": "Промокоды временно недоступны"})
        return self._send(200, {"ok": True})
    def log_message(self, fmt, *args):
        pass

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8790), Handler).serve_forever()
