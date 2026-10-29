"""Builds world-foods.json: more national food composition tables, in the same compact form as
usda-foods.json and more-foods.json (English names, per 100 g edible portion, energy in kcal, nutrients
in g, sodium in mg, carbohydrate as total carbohydrate).

Usage: python3 -I scripts/build_world_foods.py <raw-dir> <out.json>
<raw-dir> holds the official downloads, each in its own folder:
  norway/foods.json          Matvaretabellen 2024, https://www.matvaretabellen.no/api/en/foods.json
  sweden/nutrients.json      Livsmedelsverket food database (API, English names), fetched one food at a time
  swiss/swiss.xlsx           Swiss Food Composition Database V 7.1, naehrwertdaten.ch/en/downloads
  japan/main.xlsx            Standard Tables of Food Composition in Japan 2015 (7th rev.), English table

The Nordic and Swiss tables report available carbohydrate (fibre excluded), so dietary fibre is added
back. The Japanese table's "carbohydrate, total, calculated by difference" already includes fibre.
Swiss densities (g/ml) become cup, tablespoon and teaspoon portions, so volumes convert to grams.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from xlsx import sheets  # noqa: E402
from build_more_foods import KJ_PER_KCAL, num, row, total_carb, table, col  # noqa: E402

# Dataset indexes continue usda.js's DATASETS (7 is USDA Branded, looked up live).
NORWAY, SWEDEN, SWISS, JAPAN = 8, 9, 10, 11
VOLUMES = [('1 cup (240 ml)', 240), ('1 tablespoon (15 ml)', 15), ('1 teaspoon (5 ml)', 5)]


def norway(raw):
    foods, portions = [], {}
    for f in json.load(open(raw / 'norway' / 'foods.json'))['foods']:
        v = {c['nutrientId']: c.get('quantity') for c in f.get('constituents') or [] if c.get('quantity') is not None}
        kcal = (f.get('calories') or {}).get('quantity')
        if kcal is None and (f.get('energy') or {}).get('quantity') is not None:
            kcal = f['energy']['quantity'] / KJ_PER_KCAL
        fiber = v.get('Fiber')
        # "Karbo" is available carbohydrate; "Mono+Di" is total sugars ("Sukker" is added sugar only).
        r = row(f'no:{f["foodId"]}', NORWAY, f.get('foodName'), kcal, v.get('Protein'), v.get('Fett'), total_carb(v.get('Karbo'), fiber),
                fiber, v.get('Mono+Di'), v.get('Na'), v.get('Mettet'))
        if not r:
            continue
        foods.append(r)
        ps = [[p.get('portionName', '')[:60], round(p['quantity'], 1)] for p in f.get('portions') or []
              if p.get('unit') == 'g' and p.get('quantity') and p.get('portionName')]
        if ps:
            portions[r[0]] = ps[:6]
    return foods, portions


def sweden(raw):
    d = json.load(open(raw / 'sweden' / 'nutrients.json'))
    foods = []
    for f in d['foods']:
        vals = d['nutrients'].get(str(f['nummer'])) or []
        v = {}
        for x in vals:
            code, unit = x.get('euroFIRkod'), (x.get('enhet') or '').lower()
            if code == 'ENERC':
                v['kcal' if unit == 'kcal' else 'kj'] = x.get('varde')
            else:
                v[code] = x.get('varde')
        kcal = v.get('kcal') if v.get('kcal') is not None else (v['kj'] / KJ_PER_KCAL if v.get('kj') is not None else None)
        fiber = v.get('FIBT')
        carb = v.get('CHOAVL', v.get('CHO'))
        r = row(f'se:{f["nummer"]}', SWEDEN, f.get('namn'), kcal, v.get('PROT'), v.get('FAT'), total_carb(carb, fiber),
                fiber, v.get('SUGAR'), v.get('NA'), v.get('FASAT'))
        if r:
            foods.append(r)
    return foods, {}


def swiss(raw):
    sh = sheets(raw / 'swiss' / 'swiss.xlsx')
    foods, portions = [], {}
    for name in ('Generic Foods', 'Branded foods'):
        hdr, rows = table(sh[name], header_row=1)
        c = {k: col(hdr, p) for k, p in {'id': r'^ID$', 'name': r'^Name$', 'density': r'^Density', 'kcal': r'kilocalories',
                                          'kj': r'kilojoules', 'fat': r'^Fat, total', 'satfat': r'^Fatty acids, saturated',
                                          'carb': r'^Carbohydrates, available', 'sugar': r'^Sugars', 'fiber': r'^Dietary fibres',
                                          'protein': r'^Protein', 'sodium': r'^Sodium'}.items()}
        for x in rows:
            fid = x[c['id']].strip()
            if not fid:
                continue
            kcal = num(x[c['kcal']])
            if kcal is None and num(x[c['kj']]) is not None:
                kcal = num(x[c['kj']]) / KJ_PER_KCAL
            fiber = num(x[c['fiber']])
            r = row(f'ch:{fid}', SWISS, x[c['name']], kcal, num(x[c['protein']]), num(x[c['fat']]), total_carb(num(x[c['carb']]), fiber),
                    fiber, num(x[c['sugar']]), num(x[c['sodium']]), num(x[c['satfat']]))
            if not r:
                continue
            foods.append(r)
            dens = num(x[c['density']])
            if dens and 0.05 <= dens <= 2.5:
                portions[r[0]] = [[label, round(ml * dens, 1)] for label, ml in VOLUMES]
    return foods, portions


def japan(raw):
    sh = sheets(raw / 'japan' / 'main.xlsx')
    rows = sh['Table']
    hdr = [re.sub(r'\s+', ' ', h).strip() for h in rows[3]]
    c = {k: col(hdr, p) for k, p in {'item': r'^Item No', 'name': r'^Food and Description', 'kcal': r'^Energy \(kcal\)',
                                      'kj': r'^Energy \(kJ\)', 'protein': r'^Protein, calculated from reference nitrogen',
                                      'fat': r'^Lipid', 'satfat': r'^Fatty acid, saturated', 'carb': r'^Carbohydrate, total',
                                      'fiber': r'^Dietary fiber, total', 'sodium': r'^Sodium'}.items()}
    foods = []
    for x in rows[6:]:
        x = x + [''] * (len(hdr) - len(x))
        item, name = x[c['item']].strip(), x[c['name']].strip()
        # Rows without an item number are group headings; a few names were left in Japanese.
        if not re.fullmatch(r'\d{5}', item) or not name.isascii():
            continue
        kcal = num(x[c['kcal']])
        if kcal is None and num(x[c['kj']]) is not None:
            kcal = num(x[c['kj']]) / KJ_PER_KCAL
        r = row(f'jp:{item}', JAPAN, name, kcal, num(x[c['protein']]), num(x[c['fat']]), num(x[c['carb']]),
                num(x[c['fiber']]), None, num(x[c['sodium']]), num(x[c['satfat']]))
        if r:
            foods.append(r)
    return foods, {}


def main():
    raw, out = Path(sys.argv[1]), Path(sys.argv[2])
    foods, portions = [], {}
    for name, fn in [('Norway', norway), ('Sweden', sweden), ('Switzerland', swiss), ('Japan', japan)]:
        f, p = fn(raw)
        print(f'{name}: {len(f)} foods, {len(p)} with portions', file=sys.stderr)
        foods += f
        portions.update(p)
    meta = {
        'sources': [
            'Norwegian Food Safety Authority, Norwegian Food Composition Database (Matvaretabellen) 2024 (CC BY 4.0)',
            'Swedish Food Agency (Livsmedelsverket), Swedish food composition database (CC BY 4.0)',
            'Federal Food Safety and Veterinary Office, Swiss Food Composition Database V 7.1 (free use with acknowledgment)',
            'MEXT, Standard Tables of Food Composition in Japan 2015 (Seventh Revised Edition), English edition (Government of Japan Standard Terms of Use)',
        ],
        'per': '100 g edible portion',
        'fields': ['id', 'src', 'description', 'kcal', 'protein_g', 'fat_g', 'carb_g', 'fiber_g', 'sugar_g', 'sodium_mg', 'satfat_g'],
        'notes': 'Energy in kcal (kJ converted at 4.184 kJ/kcal where kcal is not reported). Carbohydrate is total carbohydrate: '
                 'dietary fibre is added to the available carbohydrate reported by the Norwegian, Swedish and Swiss tables. '
                 'Swiss volume portions are from the table\'s densities.',
    }
    out.write_text(json.dumps({'meta': meta, 'foods': foods, 'portions': portions}, ensure_ascii=False, separators=(',', ':')))
    print(f'wrote {out}: {len(foods)} foods, {out.stat().st_size / 1e6:.2f} MB', file=sys.stderr)


if __name__ == '__main__':
    main()
