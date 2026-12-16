#!/usr/bin/env python3
"""Local CMS server for editing and publishing the static CV & Resume site in docs/."""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DOCS_DIR = ROOT_DIR / "docs"
DATA_FILE = DOCS_DIR / "cv-data.js"
RESUME_FILE = DOCS_DIR / "resume.html"
IMG_DIR = DOCS_DIR / "img"
ALLOWED_IMG_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


class CmsHandler(SimpleHTTPRequestHandler):
    """Serve static docs/ files and handle local CMS save/upload API calls."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DOCS_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 10 * 1024 * 1024:
            raise ValueError("Invalid request body size")
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON payload must be an object")
        return data

    def do_GET(self) -> None:
        if self.path.split("?")[0] == "/api/health":
            self._send_json(HTTPStatus.OK, {"ok": True, "mode": "local-cms"})
            return
        super().do_GET()

    def do_POST(self) -> None:
        route = self.path.split("?")[0]
        if route == "/api/save":
            self._handle_save()
            return
        if route == "/api/save-resume":
            self._handle_save_resume()
            return
        if route == "/api/upload-photo":
            self._handle_upload_photo()
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "Not found"})

    def _handle_save(self) -> None:
        try:
            payload = self._read_json_body()
            formatted = json.dumps(payload, indent=2, ensure_ascii=False)
            content = f"window.CV_DATA = {formatted};\n"
            tmp_file = DATA_FILE.with_suffix(".js.tmp")
            tmp_file.write_text(content, encoding="utf-8")
            os.replace(tmp_file, DATA_FILE)
            self._send_json(HTTPStatus.OK, {"ok": True, "file": "docs/cv-data.js"})
        except Exception as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})

    def _handle_save_resume(self) -> None:
        try:
            payload = self._read_json_body()
            html = payload.get("html")
            if not isinstance(html, str) or not html.strip():
                raise ValueError("Missing generated resume HTML")
            tmp_file = RESUME_FILE.with_suffix(".html.tmp")
            tmp_file.write_text(html, encoding="utf-8")
            os.replace(tmp_file, RESUME_FILE)
            self._send_json(HTTPStatus.OK, {"ok": True, "file": "docs/resume.html"})
        except Exception as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})

    def _handle_upload_photo(self) -> None:
        try:
            payload = self._read_json_body()
            raw_name = Path(str(payload.get("filename", "photo.jpg"))).name
            stem = re.sub(r"[^a-zA-Z0-9._-]", "-", Path(raw_name).stem) or "photo"
            ext = Path(raw_name).suffix.lower()
            if ext not in ALLOWED_IMG_EXTS:
                raise ValueError("Only .jpg, .jpeg, .png, and .webp images are allowed")

            data_url = str(payload.get("dataUrl", ""))
            match = re.match(r"^data:image/[a-zA-Z0-9.+-]+;base64,(.+)$", data_url)
            if not match:
                raise ValueError("Invalid image data URL")

            IMG_DIR.mkdir(parents=True, exist_ok=True)
            safe_name = f"{stem}{ext}"
            target = (IMG_DIR / safe_name).resolve()
            if target.parent != IMG_DIR.resolve():
                raise ValueError("Invalid target path")

            target.write_bytes(base64.b64decode(match.group(1)))
            self._send_json(HTTPStatus.OK, {"ok": True, "path": f"img/{safe_name}"})
        except Exception as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})


def main() -> None:
    parser = argparse.ArgumentParser(description="Run local CMS editor for docs/ CV & Resume site.")
    parser.add_argument("--port", type=int, default=8080, help="Port to listen on (default: 8080)")
    parser.add_argument("--no-open", action="store_true", help="Do not auto-open browser")
    args = parser.parse_args()

    server = ReusableThreadingHTTPServer(("127.0.0.1", args.port), CmsHandler)
    url = f"http://127.0.0.1:{args.port}/?edit=1"
    resume_url = f"http://127.0.0.1:{args.port}/?mode=resume&edit=1"
    print(f"Local CV CMS running at: {url}")
    print(f"Neat Resume view at:     {resume_url}")
    print("Edit any section, save to docs/, or generate docs/resume.html, then git push.")
    print("Press Ctrl+C to stop.")

    if not args.no_open:
        webbrowser.open(url)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped local CMS server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
