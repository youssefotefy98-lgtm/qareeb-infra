"""Local stand-in for the Supabase gateway: /rest/v1 goes to the real PostgREST + database;
auth and storage are answered locally (users come from the JWT the test browser carries)."""
import base64, json, subprocess, uuid, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from jwt import token

PGRST = "http://127.0.0.1:3010"
PASS = ["authorization", "prefer", "accept", "content-type", "range", "accept-profile", "content-profile", "range-unit"]

def claims(h):
    tok = (h.get("Authorization") or "").replace("Bearer ", "") or (h.get("apikey") or "")
    try:
        p = tok.split(".")[1]; p += "=" * (-len(p) % 4)
        return json.loads(base64.urlsafe_b64decode(p)), tok
    except Exception:
        return {}, tok

def psql(sql):
    subprocess.run(["psql", "-X", "-q", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql], check=False, capture_output=True)

FILES = {}          # what the tests uploaded, by bucket/path

def one_file(data, ctype):
    """the file inside an upload: the browser sends a form, the server the bytes themselves"""
    if "boundary=" not in (ctype or ""): return data
    for part in data.split(b"--" + ctype.split("boundary=")[1].encode()):
        head, _, body = part.partition(b"\r\n\r\n")
        if b"filename=" in head: return body[:-2]
    return data

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def cors(self):
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Credentials", "true")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD")
        self.send_header("Access-Control-Expose-Headers", "Content-Range, Preference-Applied")
    def reply(self, code, body=b"", ctype="application/json", extra=None):
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        self.send_response(code); self.cors()
        self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self): self.reply(204)
    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else None
    def route(self):
        p = self.path
        if p.startswith("/rest/v1/"):
            data = self.body()
            req = urllib.request.Request(PGRST + p[len("/rest/v1"):], data=data, method=self.command)
            for k in PASS:
                if self.headers.get(k): req.add_header(k, self.headers[k])
            if not self.headers.get("authorization") and self.headers.get("apikey"):
                req.add_header("Authorization", "Bearer " + self.headers["apikey"])
            try:
                r = urllib.request.urlopen(req, timeout=30); code, out, hdr = r.status, r.read(), r.headers
            except urllib.error.HTTPError as e:
                code, out, hdr = e.code, e.read(), e.headers
            extra = {k: hdr[k] for k in ("Content-Range", "Preference-Applied") if hdr.get(k)}
            return self.reply(code, out, hdr.get("Content-Type") or "application/json", extra)
        if p.startswith("/auth/v1/user"):
            c, _ = claims(self.headers)
            if not c.get("sub"): return self.reply(401, {"message": "not logged in"})
            return self.reply(200, {"id": c["sub"], "aud": "authenticated", "role": "authenticated", "email": c.get("email"),
                                    "app_metadata": {}, "user_metadata": {}, "created_at": "2026-01-01T00:00:00Z"})
        if p.startswith("/auth/v1/admin/users"):
            if self.command == "POST":
                b = json.loads(self.body() or b"{}"); uid = str(uuid.uuid4())
                psql(f"insert into auth.users (id, email) values ('{uid}', '{(b.get('email') or '').replace(chr(39), '')}')")
                return self.reply(200, {"id": uid, "email": b.get("email"), "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": b.get("user_metadata") or {}, "created_at": "2026-01-01T00:00:00Z"})
            if self.command == "DELETE":
                uid = p.rstrip("/").split("/")[-1]; psql(f"delete from auth.users where id = '{uid}'")
                return self.reply(200, {})
            if self.command == "PUT":
                return self.reply(200, {"id": p.rstrip("/").split("/")[-1]})
            return self.reply(200, {"users": []})
        if p.startswith("/auth/v1/token"):   # password sign-in: any password but "wrong" opens the account with this email
            b = json.loads(self.body() or b"{}"); email = str(b.get("email") or "")
            uid = subprocess.run(["psql", "-X", "-tA", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-v", "e=" + email], input="select id from auth.users where email = :'e'", capture_output=True, text=True).stdout.strip()
            if not uid or b.get("password") == "wrong": return self.reply(400, {"error_code": "invalid_credentials", "msg": "Invalid login credentials"})
            return self.reply(200, {"access_token": token("authenticated", uid, email), "token_type": "bearer", "expires_in": 604800, "refresh_token": "r",
                                    "user": {"id": uid, "aud": "authenticated", "role": "authenticated", "email": email, "app_metadata": {}, "user_metadata": {}, "created_at": "2026-01-01T00:00:00Z"}})
        if p.startswith("/auth/v1/logout"): return self.reply(204)
        if p.startswith("/auth/v1/"): return self.reply(200, {})
        if p.startswith("/storage/v1/"):
            data = self.body()
            if "/object/sign/" in p and b'"paths"' in (data or b""):   # several files at once: Supabase answers with a list
                return self.reply(200, [{"path": x, "error": None, "signedURL": "/object/public/x.jpg"} for x in json.loads(data)["paths"]])
            if "/object/sign/" in p: return self.reply(200, {"signedURL": "/storage/v1/object/public/x.jpg"})
            if "/object/public/" in p: return self.reply(200, b"", "image/jpeg")
            name = p.split("/object/")[-1].split("?")[0]
            if self.command in ("POST", "PUT") and "/object/" in p: FILES[name] = one_file(data or b"", self.headers.get("Content-Type"))
            if self.command == "GET" and name in FILES: return self.reply(200, FILES[name], "image/jpeg")
            if self.command == "DELETE":
                for x in json.loads(data or b"{}").get("prefixes", []): FILES.pop(f"{name}/{x}", None)
            if self.command in ("POST", "PUT"): return self.reply(200, {"Key": p.split("/object/")[-1], "Id": str(uuid.uuid4())})
            return self.reply(200, [])
        return self.reply(404, {"message": "not here"})
    do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = do_HEAD = lambda self: self.route()

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 54321), H).serve_forever()
