"""HTTP Microservice wrapper for the SmartHome Python AI Automation Engine."""

from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from engine import evaluate_home_state


class AiHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, body: dict) -> None:
        encoded = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"status": "ok", "service": "smarthome-python-ai"})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if self.path != "/evaluate":
            self._send_json(404, {"error": "Not found"})
            return
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
            result = evaluate_home_state(payload)
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


def run_server() -> None:
    port = int(os.environ.get("AI_PORT", "5001"))
    server = ThreadingHTTPServer(("127.0.0.1", port), AiHandler)
    print(f"SmartHome Python AI Engine listening on http://127.0.0.1:{port}")
    server.serve_forever()


if __name__ == "__main__":
    run_server()
