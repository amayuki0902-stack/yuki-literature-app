#!/usr/bin/env python3
"""本機靜態伺服器（可選）。公開使用請打開 GitHub Pages 網址，唔使執行呢個檔。

路徑同 GitHub Pages 一致：http://127.0.0.1:8765/yuki-literature-app/
"""
from __future__ import annotations

import argparse
import os
import socket
import socketserver
import sys
from http.server import SimpleHTTPRequestHandler
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.abspath(__file__))
MOUNT = "/yuki-literature-app"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    extensions_map = {
        **getattr(SimpleHTTPRequestHandler, "extensions_map", {}),
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
    }

    def _redirect(self, location: str, code: int = 302):
        self.send_response(code)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def do_GET(self):
        parts = urlsplit(self.path)
        path = parts.path or "/"
        qs = f"?{parts.query}" if parts.query else ""

        if path in ("/", MOUNT):
            self._redirect(MOUNT + "/" + qs)
            return
        if path in ("/favicon.ico",):
            self._redirect(MOUNT + "/favicon.svg")
            return

        if path.startswith(MOUNT + "/"):
            rel = path[len(MOUNT):] or "/"
            self.path = rel + (("?" + parts.query) if parts.query else "")
            return super().do_GET()

        self.send_error(404, "File not found")

    def do_HEAD(self):
        parts = urlsplit(self.path)
        path = parts.path or "/"
        qs = f"?{parts.query}" if parts.query else ""
        if path in ("/", MOUNT):
            self._redirect(MOUNT + "/" + qs)
            return
        if path.startswith(MOUNT + "/"):
            self.path = path[len(MOUNT):] or "/"
            if parts.query:
                self.path += "?" + parts.query
            return super().do_HEAD()
        self.send_error(404, "File not found")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def pick_port(host: str, preferred: int) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((host if host != "0.0.0.0" else "127.0.0.1", preferred))
            return preferred
        except OSError:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]


def main():
    parser = argparse.ArgumentParser(description="論文ノート♡本機伺服器（可選）")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", default="127.0.0.1", help="用 0.0.0.0 可畀同一 Wi‑Fi 嘅 iPhone 連入")
    args = parser.parse_args()

    os.chdir(ROOT)
    host = args.host
    port = pick_port("127.0.0.1", args.port) if host in ("127.0.0.1", "localhost") else args.port

    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer((host, port), Handler) as httpd:
        url = f"http://127.0.0.1:{port}{MOUNT}/"
        print("論文ノート♡（可選本機伺服器）")
        print(f"目錄: {ROOT}")
        print(f"打開: {url}")
        print("日常請用 GitHub Pages 網址，唔使執行呢個程式。")
        if host == "0.0.0.0":
            print("已聽 0.0.0.0 — iPhone 可用電腦區網 IP 加呢個 port 開啟（同一 Wi‑Fi）。")
        print("Ctrl+C 結束")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止")
            return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
