# Membuat dashboard-preview.html: dashboard + overlay + alert dalam satu file, bisa dibuka tanpa server.
import base64, json, pathlib
P = pathlib.Path(__file__).parent / 'public'
frames = ['data:image/png;base64,' + base64.b64encode((P / f'frames/f{i}.png').read_bytes()).decode() for i in range(1, 10)]
elems = {p.stem: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode() for p in sorted((P / 'elements').glob('*.png'))}
pf = pathlib.Path(__file__).parent / 'preview-profile.json'  # opsional: contoh profil untuk pratinjau
prof = json.loads(pf.read_text()) if pf.exists() else {}
common = '<script>\n' + (P / 'common.js').read_text() + '</script>'
src = {f: (P / f).read_text().replace('<script src="common.js"></script>', common) for f in ['overlay.html', 'alert.html', 'leaderboard.html', 'viewers.html']}
bgs = {p.stem: 'data:image/jpeg;base64,' + base64.b64encode(p.read_bytes()).decode() for p in sorted((P / 'bg').glob('*.jpg'))}
inject = f"""<script>
window.EC_BASE='http://localhost:3000';
window.FRAMES={json.dumps(frames)};
window.EC_PROFILE={json.dumps(prof)};
window.BGS={json.dumps(bgs)};
window.ELEMS={json.dumps(elems)};
window.EC_SRC={json.dumps(src).replace('</','<\\/')};
window.EC_PREVIEW=function(file,q,id){{
  document.getElementById(id).srcdoc=EC_SRC[file].replace('<head>',()=>'<head><script>window.PARAMS='+JSON.stringify(String(q))+';window.FRAMES='+JSON.stringify(FRAMES)+';window.ELEMS='+JSON.stringify(ELEMS)+';window.SOUNDS='+JSON.stringify(file==='alert.html'?EC_SOUNDS:{{}})+';<\\/script>');
}};
</script>"""
idx = (P / 'index.html').read_text()
idx = idx.replace('<div class="app">', '<div style="background:#2b2b30;color:#f2f1ee;text-align:center;padding:7px 12px;font-weight:500;font-size:13px">Mode pratinjau: chat dan gift di sini hanya contoh. Link overlay baru berfungsi setelah aplikasi dijalankan.</div>\n<div class="app">', 1)
idx = idx.replace('</head>', inject + '\n</head>', 1)
out = pathlib.Path(__file__).parent / 'dashboard-preview.html'
out.write_text(idx)
print(out, round(out.stat().st_size / 1024), 'KB')
