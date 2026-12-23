import base64, hmac, hashlib, json, time, sys
SECRET = "qareeb-e2e-local-secret-not-used-anywhere-else-000"
def b64(b): return base64.urlsafe_b64encode(b).decode().rstrip("=")
def token(role, sub=None, email=None):
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    p = {"role": role, "iss": "supabase", "iat": int(time.time()), "exp": int(time.time()) + 86400 * 7, "aud": "authenticated"}
    if sub: p.update(sub=sub, email=email or "x@test")
    pb = b64(json.dumps(p).encode())
    sig = b64(hmac.new(SECRET.encode(), f"{h}.{pb}".encode(), hashlib.sha256).digest())
    return f"{h}.{pb}.{sig}"
if __name__ == "__main__":
    print(token(*sys.argv[1:]))
