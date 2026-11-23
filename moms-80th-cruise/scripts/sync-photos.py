#!/usr/bin/env python3
"""Builds src/data/photos.json from the Wikimedia Commons research and attaches photo ids to
ships (src/data/ships.json) and places (src/data/places.json). Safe to re-run.

Inputs (research/raw/):
  photos.json                   ship photos found on Commons (exact-ship categories)
  place-photo-candidates.json   place photos found on Commons (free licences, landscape, >=1600px)
  photos-downloaded.json        photos already saved to public/photos/ (preferred)
  photo-rejects.json            optional list of photo ids judged unsuitable after viewing

A photo that has not been downloaded yet is linked directly from Wikimedia's servers
(upload.wikimedia.org, standard 960px thumbnail), which Wikimedia permits."""
import json, os, re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW = os.path.join(ROOT, 'research', 'raw')
D = os.path.join(ROOT, 'src', 'data')


def load(name, default):
    p = os.path.join(RAW, name)
    return json.load(open(p)) if os.path.exists(p) else default


ship_photos = load('photos.json', {'photos': []})['photos']
cands = load('place-photo-candidates.json', {})
downloaded = {r['id']: r for r in load('photos-downloaded.json', []) if os.path.exists(os.path.join(ROOT, 'public', r['file']))}
REJECT = set(load('photo-rejects.json', []))

SHIP_IDS = {
    'Crystal Symphony': 'crystal-symphony', 'Explora I': 'explora-i', 'Explora II': 'explora-ii', 'MSC Seaview': 'msc-seaview',
    'Queen Elizabeth (2010)': 'queen-elizabeth', 'Norwegian Sun': 'norwegian-sun', 'Explorer of the Seas': 'explorer-of-the-seas',
    'Celebrity Infinity': 'celebrity-infinity', 'Odyssey of the Seas': 'odyssey-of-the-seas',
}
PLACE_COUNT = {'positano': 2, 'amalfi': 2, 'dubrovnik-gruz': 2, 'kotor': 2}

places = json.load(open(os.path.join(D, 'places.json')))
place_by = {p['id']: p for p in places}
ships = json.load(open(os.path.join(D, 'ships.json')))
ship_by = {s['id']: s for s in ships}


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def clean_title(t):
    t = re.sub(r'^File:', '', t)
    return re.sub(r'\.(jpe?g|png|tiff?)$', '', t, flags=re.I).replace('_', ' ')


def remote(thumb):
    url = re.sub(r'^https://thumb\.wikimedia\.org/', 'https://upload.wikimedia.org/', thumb).split('?')[0]
    return re.sub(r'/\d+px-', '/960px-', url)


photos, for_ship, for_place = [], {}, {}

count = {}
for p in ship_photos:
    s = slug(p['subject'].replace('(2010)', ''))
    count[s] = count.get(s, 0) + 1
    pid = f'ship-{s}-{count[s]}'
    if pid in REJECT:
        continue
    sid = SHIP_IDS.get(p['subject'])
    name = ship_by[sid]['name'] if sid in ship_by else p['subject']
    interior = bool(p.get('interior'))
    photos.append({
        'id': pid, 'file': downloaded[pid]['file'] if pid in downloaded else remote(p['thumb1280']),
        'alt': f"{name} — " + (f"on board: {clean_title(p['fileTitle'])}" if interior else 'the ship'),
        'caption': clean_title(p['fileTitle']), 'author': (p['author'] or 'Wikimedia Commons contributor')[:80],
        'license': p['license'], 'licenseUrl': p.get('licenseUrl', ''), 'sourceUrl': p['pageUrl'],
        'subject': 'public-space' if interior else 'ship', 'exactShip': True,
    })
    for_ship.setdefault(sid, []).append((pid, interior, 'suite' in p['fileTitle'].lower()))

KW = load('place-photo-keywords.json', {})
for place_id, lst in cands.items():
    if place_id not in place_by:
        continue
    # only photos whose file title names the place (search results can be of a neighbouring town)
    lst = [c for c in lst if any(k in c['title'].lower() for k in KW.get(place_id, [place_id]))]
    for i, c in enumerate(lst[:PLACE_COUNT.get(place_id, 1)]):
        pid = f'place-{place_id}' + ('' if i == 0 else f'-{i + 1}')
        if pid in REJECT:
            continue
        pl = place_by[place_id]
        photos.append({
            'id': pid, 'file': downloaded[pid]['file'] if pid in downloaded else remote(c['thumb']),
            'alt': f"{pl['name']}, {pl['country']}", 'caption': clean_title(c['title']), 'author': (c['author'] or 'Wikimedia Commons contributor')[:80],
            'license': c['license'], 'licenseUrl': c.get('licenseUrl', ''), 'sourceUrl': c['pageUrl'], 'subject': 'place',
        })
        for_place.setdefault(place_id, []).append(pid)

# Preferred hero photo per ship (chosen after viewing: the ship fills the frame)
HERO = {'norwegian-sun': 'ship-norwegian-sun-2', 'queen-elizabeth': 'ship-queen-elizabeth-1'}
for s in ships:
    lst = for_ship.get(s['id'], [])
    s['photos'] = [pid for pid, interior, suite in sorted(lst, key=lambda x: (x[1], x[0] != HERO.get(s['id']), x[0])) if not suite]
    s['suitePhotos'] = [pid for pid, interior, suite in lst if suite]
for p in places:
    if for_place.get(p['id']):
        p['photo'] = for_place[p['id']][0]

json.dump(photos, open(os.path.join(D, 'photos.json'), 'w'), indent=1, ensure_ascii=False)
json.dump(ships, open(os.path.join(D, 'ships.json'), 'w'), indent=1, ensure_ascii=False)
json.dump(places, open(os.path.join(D, 'places.json'), 'w'), indent=1, ensure_ascii=False)
local = sum(1 for p in photos if not p['file'].startswith('http'))
print(f'{len(photos)} photos ({local} local, {len(photos) - local} linked from Wikimedia); '
      f'ships with photos: {sum(1 for s in ships if s["photos"])}; places with photos: {sum(1 for p in places if p.get("photo"))}')
