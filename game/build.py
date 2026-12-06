"""Builds the game into one self-contained HTML file.

  python3 build.py        production: written to ../web/public/play/index.html (no test code, no URL overrides)
  python3 build.py dev    development: written to dist/dev.html (adds the stand-in chain behind ?mockchain=1)

Needs: npm install (esbuild, three, ethers) and Pillow.
"""
import base64, subprocess, sys, io, os
from PIL import Image
H = os.path.dirname(os.path.abspath(__file__)) + '/'
MODE = sys.argv[1] if len(sys.argv) > 1 else 'prod'
os.makedirs(H + 'dist', exist_ok=True)
r = subprocess.run(['npx', 'esbuild', 'src/main.js', '--bundle', '--minify', '--format=iife', '--define:__DEV__=' + ('false' if MODE == 'prod' else 'true'), '--outfile=dist/game.js', '--log-level=warning'], cwd=H, capture_output=True, text=True)
if r.returncode: print(r.stderr); sys.exit(1)
def b64(p, mime): return 'data:%s;base64,' % mime + base64.b64encode(open(p, 'rb').read()).decode()
def webp(p, maxh):
    im = Image.open(p)
    if im.height > maxh: im = im.resize((int(im.width * maxh / im.height), maxh), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'WEBP', quality=88); return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()
A = H + 'assets/'
fonts = ''.join("@font-face{font-family:%s;font-weight:%d;src:url(%s) format('woff2')}\n" % (fam, w, b64(A + 'fonts/' + f, 'font/woff2')) for fam, w, f in [('SG', 400, 'space-grotesk-latin-400-normal.woff2'), ('SG', 500, 'space-grotesk-latin-500-normal.woff2'), ('SG', 700, 'space-grotesk-latin-700-normal.woff2'), ('JB', 400, 'jetbrains-mono-latin-400-normal.woff2'), ('JB', 700, 'jetbrains-mono-latin-700-normal.woff2')])
s = open(H + 'src/shell.html').read()
s = s.replace('/*FONTS*/', fonts).replace('IMG_GARY', webp(A + 'gary2.png', 776)).replace('IMG_SITBIG', webp(A + 'sitbig.png', 900)).replace('IMG_SIT', webp(A + 'sitbig.png', 560))
s = s.replace('IMG_FEEDS', b64(A + 'feeds.jpg', 'image/jpeg')).replace('IMG_BOSS', webp(A + 'boss.png', 900))
s = s.replace('/*BUNDLE*/', open(H + 'dist/game.js').read().replace('</script>', '<\\/script>'))
out = H + 'dist/dev.html' if MODE == 'dev' else os.path.join(H, '..', 'web', 'public', 'play', 'index.html')
open(out, 'w').write(s); print(os.path.normpath(out), len(s) // 1024, 'KB')
# The small script shared by the site pages (ladder, profile): the player key and signed requests.
if MODE != 'dev':
    site = os.path.join(H, '..', 'web', 'public', 'assets', 'app.js')
    r = subprocess.run(['npx', 'esbuild', 'site/app.js', '--bundle', '--minify', '--format=iife', '--outfile=' + site, '--log-level=warning'], cwd=H, capture_output=True, text=True)
    if r.returncode: print(r.stderr); sys.exit(1)
    print(os.path.normpath(site), os.path.getsize(site) // 1024, 'KB')
