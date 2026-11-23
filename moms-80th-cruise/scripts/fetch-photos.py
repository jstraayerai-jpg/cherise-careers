"""Slow, polite Wikimedia Commons fetcher (usage: python3 scripts/fetch-photos.py, then python3 scripts/sync-photos.py) (one request at a time, backs off on 429).
1) downloads the ship photos already found (research/raw/photos.json)
2) searches Commons for place photos and downloads the best candidate(s)
Writes research/raw/photos-downloaded.json with metadata for everything saved."""
import json, os, re, sys, time, urllib.parse, urllib.request, html

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
OUT_DIR = ROOT + 'public/photos/'
os.makedirs(OUT_DIR, exist_ok=True)
UA = 'FamilyCruisePlanner/1.0 (personal non-commercial trip-planning site; low volume)'
LOG = sys.stdout


def log(*a):
    print(*a, file=LOG, flush=True)


def get(url, binary=False, tries=4):
    wait = 20
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
                return data if binary else data.decode('utf-8')
        except urllib.error.HTTPError as e:
            log('HTTP', e.code, url[:120], 'retry in', wait)
            if e.code in (429, 503, 502):
                time.sleep(wait)
                wait = min(wait * 2, 90)
                continue
            return None
        except Exception as e:
            log('ERR', e, url[:120])
            time.sleep(wait)
    return None


FREE = re.compile(r'^(CC BY|CC0|Public domain|PD)', re.I)
results = []
done_path = ROOT + 'research/raw/photos-downloaded.json'
if os.path.exists(done_path):
    results = json.load(open(done_path))
have = {r['id'] for r in results}


def save():
    json.dump(results, open(done_path, 'w'), indent=1, ensure_ascii=False)


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def download(pid, thumb, meta):
    if pid in have:
        return True
    for width in ('960px', '1280px'):
        url = re.sub(r'/\d+px-', f'/{width}-', thumb)
        data = get(url, binary=True)
        if data and len(data) > 20000:
            fn = f'photos/{pid}.jpg'
            open(ROOT + 'public/' + fn, 'wb').write(data)
            meta = dict(meta, id=pid, file=fn, bytes=len(data))
            results.append(meta)
            have.add(pid)
            save()
            log('saved', pid, len(data))
            time.sleep(6)
            return True
        time.sleep(10)
    log('FAILED download', pid)
    return False



# ---- 2. places ----
PLACES = [
    ('positano', 'Positano', 2), ('amalfi', 'Amalfi Italy town', 2), ('ravello', 'Ravello Villa Cimbrone', 1), ('maiori', 'Maiori', 1), ('sorrento', 'Sorrento', 1),
    ('salerno', 'Salerno lungomare', 1), ('naples', 'Naples Vesuvius gulf', 1), ('capri', 'Faraglioni Capri', 1), ('dubrovnik-gruz', 'Dubrovnik old town', 2),
    ('kotor', 'Kotor bay', 2), ('split', 'Split Riva Croatia', 1), ('corfu', 'Corfu town', 1), ('catania', 'Catania', 1), ('giardini-naxos', 'Taormina', 1),
    ('messina', 'Messina Sicily', 1), ('valletta', 'Valletta Grand Harbour', 1), ('palermo', 'Palermo', 1), ('barcelona', 'Barcelona', 1), ('marseille', 'Marseille Vieux-Port', 1),
    ('genoa', 'Portofino', 1), ('civitavecchia', 'Civitavecchia', 1), ('ravenna', 'Ravenna Basilica San Vitale', 1), ('trieste', 'Trieste Piazza Unità', 1), ('zadar', 'Zadar', 1),
    ('rovinj', 'Rovinj', 1), ('milos', 'Milos Greece', 1), ('piraeus', 'Acropolis Athens', 1), ('ibiza', 'Ibiza Dalt Vila', 1), ('bar-montenegro', 'Bar Montenegro', 1),
    ('venice-fusina', 'Venice Grand Canal', 1), ('tunis', 'Sidi Bou Said', 1), ('atrani', 'Atrani', 1), ('santorini', 'Santorini Oia', 1), ('mykonos', 'Mykonos', 1),
]
API = 'https://commons.wikimedia.org/w/api.php?'


def search(q, quality):
    srch = f'{q} filetype:bitmap' + (' incategory:Quality_images' if quality else '')
    params = {'action': 'query', 'format': 'json', 'generator': 'search', 'gsrsearch': srch, 'gsrnamespace': '6', 'gsrlimit': '20',
              'prop': 'imageinfo', 'iiprop': 'url|size|extmetadata', 'iiurlwidth': '1280'}
    txt = get(API + urllib.parse.urlencode(params))
    time.sleep(35)
    if not txt:
        return []
    try:
        pages = json.loads(txt).get('query', {}).get('pages', {})
    except Exception:
        return []
    out = []
    for pg in pages.values():
        ii = (pg.get('imageinfo') or [{}])[0]
        md = ii.get('extmetadata', {})
        lic = html.unescape(re.sub('<[^>]+>', '', md.get('LicenseShortName', {}).get('value', '')))
        if not FREE.match(lic):
            continue
        w, h = ii.get('width', 0), ii.get('height', 0)
        if w < 1600 or h == 0 or w / h < 1.25:
            continue
        artist = html.unescape(re.sub('<[^>]+>', '', md.get('Artist', {}).get('value', ''))).strip()
        cats = md.get('Categories', {}).get('value', '')
        score = (3 if 'Featured' in cats else 0) + (2 if 'Quality' in cats else 0) + min(w, 6000) / 3000 - (1 if re.search(r'map|panorama|night|interior|church|museum|detail', pg['title'], re.I) else 0)
        out.append({'title': pg['title'], 'thumb': ii.get('thumburl', ''), 'pageUrl': ii.get('descriptionurl', ''), 'width': w, 'height': h, 'author': artist[:120], 'license': lic,
                    'licenseUrl': md.get('LicenseUrl', {}).get('value', ''), 'depicts': html.unescape(re.sub('<[^>]+>', '', md.get('ImageDescription', {}).get('value', '')))[:200], 'score': score})
    return sorted(out, key=lambda x: -x['score'])



cands_path = ROOT + 'research/raw/place-photo-candidates.json'
cands = json.load(open(cands_path)) if os.path.exists(cands_path) else {}
KW = json.load(open(ROOT + 'research/raw/place-photo-keywords.json'))
def ok(pid, c):
    t = c['title'].lower()
    return any(k in t for k in KW.get(pid, [pid]))
PRIORITY = ['positano', 'amalfi', 'dubrovnik-gruz', 'kotor', 'ravello', 'salerno', 'sorrento', 'split', 'naples', 'capri', 'maiori', 'corfu', 'valletta', 'giardini-naxos',
            'catania', 'palermo', 'messina', 'barcelona', 'marseille', 'genoa', 'civitavecchia', 'ravenna', 'trieste', 'zadar', 'rovinj', 'milos', 'piraeus', 'ibiza',
            'bar-montenegro', 'venice-fusina', 'tunis', 'atrani', 'santorini', 'mykonos']
QUERY = {pid: (q, n) for pid, q, n in PLACES}
for pid in PRIORITY:
    q, n = QUERY[pid]
    if pid not in cands or not [c for c in cands[pid] if ok(pid, c)]:
        c = search(q, True)
        if len([x for x in c if ok(pid, x)]) < n:
            c += search(q, False)
        cands[pid] = c[:12]
        json.dump(cands, open(cands_path, 'w'), indent=1, ensure_ascii=False)
        log('searched', pid, len(c))
    for i, c in enumerate([c for c in cands.get(pid, []) if ok(pid, c)][:1]):
        thumb = re.sub(r'^https://thumb\.wikimedia\.org/', 'https://upload.wikimedia.org/', c['thumb']).split('?')[0]
        download(f'place-{pid}', thumb, {'subject': pid, 'subjectType': 'place', 'title': c['title'], 'author': c['author'], 'license': c['license'],
                 'licenseUrl': c['licenseUrl'], 'pageUrl': c['pageUrl'], 'depicts': c['depicts'], 'width': c['width'], 'height': c['height']})
log('PLACES DONE')
# remaining ship photos (gallery extras)
_ships = json.load(open(ROOT + 'research/raw/photos.json'))['photos']
_count = {}
for p in _ships:
    s = slug(p['subject'].replace('(2010)', ''))
    _count[s] = _count.get(s, 0) + 1
    download(f'ship-{s}-{_count[s]}', p['thumb1280'], {'subject': p['subject'], 'subjectType': 'ship', 'title': p['fileTitle'], 'author': p['author'], 'license': p['license'],
        'licenseUrl': p.get('licenseUrl', ''), 'pageUrl': p['pageUrl'], 'depicts': p.get('depicts', ''), 'interior': p.get('interior', False), 'width': p['width'], 'height': p['height']})
log('ALL DONE', len(results))
