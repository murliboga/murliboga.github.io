#!/usr/bin/env python3
"""Local admin server for Art from Heart.

Serves the site and a small admin API on 127.0.0.1 only (never on the network).
Run:   python3 admin/server.py            then open  http://127.0.0.1:8765/admin/
Setup: python3 admin/server.py --init     creates the login (prints the password once)
       python3 admin/server.py --passwd   sets a new password
Only the Python standard library is used. Image resizing uses macOS `sips`
(or Pillow if installed).
"""
import hashlib, hmac, json, os, re, secrets, shutil, subprocess, sys, tempfile, time, getpass
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
ADMIN = os.path.join(ROOT, 'admin')
SECRETS = os.path.join(ADMIN, 'secrets.json')
BACKUPS = os.path.join(ADMIN, 'backups')
IMG = os.path.join(ROOT, 'img')
DATA = os.path.join(ROOT, 'data.json')
ORIG = os.path.realpath(os.path.join(ROOT, '..', 'art-from-heart-originals'))
PORT = int(os.environ.get('PORT', '8765'))
HOST = '127.0.0.1'
MAX_UPLOAD = 40 * 1024 * 1024
SESSION_TTL = 12 * 3600
ACCENTS = {'lagoon', 'reef', 'tide', 'deep', 'abyss', 'coral', 'terracotta', 'gold'}
RESERVED = {'top', 'hall', 'message', 'gallery', 'about', 'room', 'modal', 'scene', 'nav', 'dots', 'admin', 'img', 'c'}
KEY_RE = re.compile(r'^[a-z0-9][a-z0-9-]{0,39}$')
FILE_RE = re.compile(r'^[A-Za-z0-9._-]{1,120}\.(jpg|jpeg|png|webp)$')
ID_RE = re.compile(r'^[A-Za-z0-9._-]{1,120}$')
SESSIONS = {}
FAILS = {}


# ---------- credentials ----------
def hash_pw(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    h = hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return salt.hex(), h.hex()


def load_secrets():
    with open(SECRETS) as f:
        return json.load(f)


def save_secrets(user, password):
    salt, h = hash_pw(password)
    tmp = SECRETS + '.tmp'
    with open(tmp, 'w') as f:
        json.dump({'username': user, 'salt': salt, 'hash': h}, f)
    os.chmod(tmp, 0o600)
    os.replace(tmp, SECRETS)


def check_login(user, password):
    try:
        s = load_secrets()
    except Exception:
        return False
    _, h = hash_pw(password, bytes.fromhex(s['salt']))
    ok_pw = hmac.compare_digest(h, s['hash'])
    ok_user = hmac.compare_digest(user.encode(), s['username'].encode())
    return ok_pw and ok_user


# ---------- images ----------
def sniff(b):
    if b[:3] == b'\xff\xd8\xff':
        return 'jpg'
    if b[:8] == b'\x89PNG\r\n\x1a\n':
        return 'png'
    if b[:4] == b'RIFF' and b[8:12] == b'WEBP':
        return 'webp'
    if b[4:8] == b'ftyp' and b[8:12] in (b'heic', b'heix', b'mif1', b'heim', b'hevc'):
        return 'heic'
    return None


def sips_dims(path):
    out = subprocess.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'orientation', path],
                         capture_output=True, text=True, timeout=30).stdout
    v = {}
    for line in out.splitlines()[1:]:
        if ':' in line:
            k, x = line.split(':', 1)
            v[k.strip()] = x.strip()
    w, h = int(v['pixelWidth']), int(v['pixelHeight'])
    if v.get('orientation', '1') in ('5', '6', '7', '8'):
        w, h = h, w
    return w, h


def make_web_copy(src, dst, longest):
    if shutil.which('sips'):
        w0, h0 = sips_dims(src)
        args = ['sips'] + (['-Z', str(longest)] if max(w0, h0) > longest else [])  # never enlarge small pictures
        subprocess.run(args + ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', src, '--out', dst],
                       capture_output=True, timeout=120, check=True)
        return sips_dims(dst)
    try:
        from PIL import Image, ImageOps
    except ImportError:
        raise RuntimeError('No image tool found. Install Pillow (pip3 install pillow) or run on macOS.')
    im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
    im.thumbnail((longest, longest))
    im.save(dst, 'JPEG', quality=80)
    return im.size


# ---------- data ----------
def clean_text(v, n):
    return v.strip()[:n] if isinstance(v, str) else ''


def img_exists(name):
    return bool(FILE_RE.match(name)) and os.path.isfile(os.path.join(IMG, name))


def validate(d):
    if not isinstance(d, dict) or not isinstance(d.get('categories'), list) or len(d['categories']) > 200:
        raise ValueError('bad structure')
    seen, out = set(), []
    for c in d['categories']:
        key = c.get('key', '')
        if not KEY_RE.match(key) or key in RESERVED or key in seen:
            raise ValueError('bad or duplicate category key: %r' % key)
        seen.add(key)
        banner = c.get('banner', '') or ''
        if banner and not img_exists(banner):
            raise ValueError('banner image missing: %s' % banner)
        accent = c.get('accent', 'lagoon')
        if accent not in ACCENTS:
            raise ValueError('bad accent')
        items, ids = [], set()
        for it in c.get('items', []):
            iid, f = it.get('id', ''), it.get('f', '')
            if not ID_RE.match(iid) or iid in ids or not img_exists(f):
                raise ValueError('bad artwork %r' % iid)
            ids.add(iid)
            items.append({'id': iid, 'f': f, 't': clean_text(it.get('t'), 120), 'd': clean_text(it.get('d'), 2000),
                          'm': clean_text(it.get('m'), 120), 'y': clean_text(it.get('y'), 40), 's': clean_text(it.get('s'), 60),
                          'w': int(it.get('w', 0)), 'h': int(it.get('h', 0))})
        out.append({'key': key, 'title': clean_text(c.get('title'), 100) or key, 'tag': clean_text(c.get('tag'), 160),
                    'desc': clean_text(c.get('desc'), 4000), 'type': clean_text(c.get('type'), 160),
                    'date': clean_text(c.get('date'), 80), 'place': clean_text(c.get('place'), 120),
                    'form': clean_text(c.get('form'), 20), 'accent': accent, 'banner': banner,
                    'visible': bool(c.get('visible', False)), 'items': items})
    return {'version': 1, 'categories': out}


def save_data(d):
    os.makedirs(BACKUPS, exist_ok=True)
    if os.path.exists(DATA):
        shutil.copy2(DATA, os.path.join(BACKUPS, 'data-%d.json' % int(time.time())))
        old = sorted(os.listdir(BACKUPS))
        for f in old[:-30]:
            os.remove(os.path.join(BACKUPS, f))
    tmp = DATA + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DATA)
    # remove admin-uploaded images that nothing refers to any more (originals are kept)
    used = set()
    for c in d['categories']:
        used.add(c['banner'])
        used.update(i['f'] for i in c['items'])
    for f in os.listdir(IMG):
        if (f.startswith('u-') or f.startswith('b-')) and f not in used:
            os.remove(os.path.join(IMG, f))


# ---------- http ----------
class H(SimpleHTTPRequestHandler):
    server_version = 'AFHAdmin'

    def log_message(self, fmt, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        super().end_headers()

    def host_ok(self):
        h = self.headers.get('Host', '')
        return h in ('%s:%d' % (HOST, PORT), 'localhost:%d' % PORT)

    def json(self, code, obj, headers=None):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def session(self):
        for part in self.headers.get('Cookie', '').split(';'):
            k, _, v = part.strip().partition('=')
            if k == 'afh_session' and SESSIONS.get(v, 0) > time.time():
                return v
        return None

    def read_body(self, limit):
        n = int(self.headers.get('Content-Length') or 0)
        if n > limit:
            raise ValueError('file too large')
        return self.rfile.read(n)

    def read_json(self):
        return json.loads(self.read_body(2_000_000) or b'{}')

    # static files: block anything private
    def static_ok(self):
        p = urlparse(self.path).path
        parts = [x for x in p.split('/') if x]
        if any(x.startswith('.') or x.endswith('.py') or x in ('content', 'backups', 'secrets.json') for x in parts):
            return False
        return True

    def do_GET(self):
        if not self.host_ok():
            return self.json(403, {'error': 'bad host'})
        path = urlparse(self.path).path
        if path.startswith('/api/'):
            return self.api('GET', path)
        if not self.static_ok():
            return self.json(404, {'error': 'not found'})
        return super().do_GET()

    def do_HEAD(self):
        if not self.static_ok():
            return self.json(404, {})
        return super().do_HEAD()

    def do_POST(self):
        self.mutate('POST')

    def do_PUT(self):
        self.mutate('PUT')

    def mutate(self, method):
        if not self.host_ok():
            return self.json(403, {'error': 'bad host'})
        origin = self.headers.get('Origin')
        if origin and origin not in ('http://%s:%d' % (HOST, PORT), 'http://localhost:%d' % PORT):
            return self.json(403, {'error': 'bad origin'})
        if self.headers.get('X-Requested-With') != 'afh':
            return self.json(403, {'error': 'missing header'})
        path = urlparse(self.path).path
        if not path.startswith('/api/'):
            return self.json(404, {'error': 'not found'})
        try:
            self.api(method, path)
        except ValueError as e:
            self.json(400, {'error': str(e)})
        except subprocess.TimeoutExpired:
            self.json(504, {'error': 'timed out'})
        except Exception as e:  # keep the server alive, never leak a traceback to the page
            sys.stderr.write('API error: %r\n' % (e,))
            self.json(500, {'error': 'server error: %s' % e})

    # ---------- API ----------
    def api(self, method, path):
        ip = self.client_address[0]
        if (method, path) == ('POST', '/api/login'):
            n, until = FAILS.get(ip, (0, 0))
            if until > time.time():
                return self.json(429, {'error': 'Too many tries. Wait a minute and try again.'})
            b = self.read_json()
            if check_login(str(b.get('username', '')), str(b.get('password', ''))):
                FAILS.pop(ip, None)
                tok = secrets.token_urlsafe(32)
                SESSIONS[tok] = time.time() + SESSION_TTL
                return self.json(200, {'ok': True}, {'Set-Cookie': 'afh_session=%s; HttpOnly; SameSite=Strict; Path=/; Max-Age=%d' % (tok, SESSION_TTL)})
            n += 1
            FAILS[ip] = (n, time.time() + 60 if n >= 5 else 0)
            time.sleep(0.8)
            return self.json(401, {'error': 'Wrong username or password.'})

        tok = self.session()
        if not tok:
            return self.json(401, {'error': 'login required'})

        if (method, path) == ('GET', '/api/me'):
            return self.json(200, {'user': load_secrets()['username']})
        if (method, path) == ('POST', '/api/logout'):
            SESSIONS.pop(tok, None)
            return self.json(200, {'ok': True}, {'Set-Cookie': 'afh_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'})
        if (method, path) == ('GET', '/api/data'):
            with open(DATA, encoding='utf-8') as f:
                return self.json(200, json.load(f))
        if (method, path) == ('PUT', '/api/data'):
            d = validate(self.read_json())
            save_data(d)
            return self.json(200, {'ok': True})
        if (method, path) == ('POST', '/api/upload'):
            return self.upload()
        if (method, path) == ('POST', '/api/password'):
            b = self.read_json()
            s = load_secrets()
            if not check_login(s['username'], str(b.get('current', ''))):
                return self.json(401, {'error': 'Current password is wrong.'})
            new = str(b.get('new', ''))
            if len(new) < 10:
                raise ValueError('New password must be at least 10 characters.')
            save_secrets(s['username'], new)
            SESSIONS.clear()
            return self.json(200, {'ok': True})
        if (method, path) == ('POST', '/api/publish'):
            return self.publish()
        return self.json(404, {'error': 'not found'})

    def upload(self):
        q = parse_qs(urlparse(self.path).query)
        kind = (q.get('kind') or ['art'])[0]
        if kind not in ('art', 'banner'):
            raise ValueError('bad kind')
        body = self.read_body(MAX_UPLOAD)
        ext = sniff(body[:16])
        if not ext:
            raise ValueError('That file is not a JPG, PNG, WEBP or HEIC picture.')
        stem = '%s-%d-%s' % ('b' if kind == 'banner' else 'u', int(time.time()), secrets.token_hex(2))
        os.makedirs(IMG, exist_ok=True)
        os.makedirs(ORIG, exist_ok=True)
        tmpd = tempfile.mkdtemp()
        try:
            src = os.path.join(tmpd, 'in.' + ext)
            with open(src, 'wb') as f:
                f.write(body)
            shutil.copy2(src, os.path.join(ORIG, '%s-original.%s' % (stem, ext)))
            dst = os.path.join(IMG, stem + '.jpg')
            w, h = make_web_copy(src, dst, 2400 if kind == 'banner' else 1800)
        finally:
            shutil.rmtree(tmpd, ignore_errors=True)
        self.json(200, {'id': stem, 'f': stem + '.jpg', 'w': w, 'h': h})

    def publish(self):
        if not os.path.isdir(os.path.join(ROOT, '.git')):
            raise ValueError('This folder is not connected to GitHub yet. Ask Claude to set up the repository first.')

        def git(*args):
            r = subprocess.run(['git'] + list(args), cwd=ROOT, capture_output=True, text=True, timeout=120)
            return r.returncode, (r.stdout + r.stderr).strip()
        log = []
        for args in (['add', 'data.json', 'img'], ['commit', '-m', 'Update gallery from admin'], ['push']):
            code, out = git(*args)
            log.append('$ git ' + ' '.join(args) + '\n' + out)
            if code != 0 and args[0] != 'commit':
                return self.json(500, {'error': 'git %s failed' % args[0], 'log': '\n\n'.join(log)})
        self.json(200, {'ok': True, 'log': '\n\n'.join(log)})


def main():
    if '--init' in sys.argv:
        if os.path.exists(SECRETS):
            print('Login already exists. Use --passwd to change the password.')
            return
        pw = secrets.token_urlsafe(9)
        save_secrets('murli', pw)
        print('Admin login created.\n  username: murli\n  password: %s\nSave it now; it is not stored anywhere readable.' % pw)
        return
    if '--passwd' in sys.argv:
        user = input('Username [murli]: ').strip() or 'murli'
        pw = getpass.getpass('New password (10+ characters): ')
        if len(pw) < 10:
            sys.exit('Too short.')
        save_secrets(user, pw)
        print('Saved.')
        return
    if not os.path.exists(SECRETS):
        sys.exit('No login yet. Run:  python3 admin/server.py --init')
    srv = ThreadingHTTPServer((HOST, PORT), partial(H, directory=ROOT))
    print('Art from Heart admin:  http://%s:%d/admin/   (site preview: http://%s:%d/)' % (HOST, PORT, HOST, PORT))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
