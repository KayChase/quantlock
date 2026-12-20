"""Minimal SMTP server that supports STARTTLS, for testing the scanner offline.

openssl s_server has no STARTTLS mode, so we use Python's ssl module. Its key
exchange groups come from whatever OpenSSL Python links against.
"""

from __future__ import annotations

import socket
import ssl
import threading
from pathlib import Path


class StartTLSServer:
    def __init__(self, cert: Path, key: str | Path, *, offer_starttls: bool = True) -> None:
        self.ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        self.ctx.load_cert_chain(str(cert), str(key))
        self.offer_starttls = offer_starttls
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(16)
        self.port: int = self.sock.getsockname()[1]
        self._stop = False
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        while not self._stop:
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self._handle, args=(conn,), daemon=True).start()

    def _handle(self, conn: socket.socket) -> None:
        conn.settimeout(10)
        f = conn.makefile("rb")
        try:
            conn.sendall(b"220 stub.test ESMTP\r\n")
            while line := f.readline():
                cmd = line.strip().upper()
                if cmd.startswith((b"EHLO", b"HELO")):
                    ext = (
                        b"250-stub.test\r\n250 STARTTLS\r\n"
                        if self.offer_starttls
                        else b"250 stub.test\r\n"
                    )
                    conn.sendall(ext)
                elif cmd == b"STARTTLS" and self.offer_starttls:
                    conn.sendall(b"220 Ready to start TLS\r\n")
                    with self.ctx.wrap_socket(conn, server_side=True) as tls:
                        tls.recv(1024)  # wait for the client to close
                    return
                elif cmd == b"QUIT":
                    conn.sendall(b"221 bye\r\n")
                    return
                else:
                    conn.sendall(b"502 not implemented\r\n")
        except (OSError, ssl.SSLError):
            pass
        finally:
            conn.close()

    def stop(self) -> None:
        self._stop = True
        self.sock.close()
