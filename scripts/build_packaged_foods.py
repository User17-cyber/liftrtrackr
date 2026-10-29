"""Builds packaged-foods.json: the most-scanned packaged foods sold in the US, Canada, the UK, Ireland,
Australia and New Zealand, from Open Food Facts, in the same compact form as usda-foods.json
(per 100 g, energy in kcal, nutrients in g, sodium in mg, carbohydrate as total carbohydrate), with each
product's label serving as a portion. Ids are "off:<barcode>", so a barcode read from a photo finds its
product directly.

Usage: python3 -I scripts/build_packaged_foods.py <products.csv.gz> <out.json> [max-products]
The input is the full export, https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz

Open Food Facts is crowd-sourced, so rows are kept only when the label values are complete and
consistent: calories within 20% of what protein, carbohydrate and fat imply, no data-quality errors
flagged, and an English product name. US and Canadian labels give total carbohydrate; UK, Irish,
Australian and New Zealand labels give available carbohydrate, so fibre is added back for products sold
only there.
"""
import csv
import gzip
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build_more_foods import KJ_PER_KCAL, row  # noqa: E402

OFF = 12
TOTAL_CARB = {'United States', 'Canada'}
AVAILABLE_CARB = {'United Kingdom', 'Ireland', 'Australia', 'New Zealand'}
# GS1 company prefixes registered in those countries: US and Canada (UPC, or EAN-13 starting 0 or 1),
# UK 500-509, Ireland 539, Australia 930-939, New Zealand 940-949.
LOCAL_PREFIX = re.compile(r'^(?:\d{12}$|0|1[0-3]|50|539|93|94)')


def f(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x and x >= 0 else None


def english(s):
    letters = [ch for ch in s if ch.isalpha()]
    return len(letters) >= 3 and sum(ch.isascii() for ch in letters) / len(letters) > 0.95


def title(s):
    s = re.sub(r'\s+', ' ', s).strip()
    return s.title() if s.isupper() or s.islower() else s


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    limit = int(sys.argv[3]) if len(sys.argv) > 3 else 60000
    csv.field_size_limit(1 << 30)
    best = {}
    seen = 0
    with gzip.open(src, 'rt', encoding='utf-8', errors='replace', newline='') as fh:
        # A few rows carry stray NUL bytes, which the csv module rejects.
        rd = csv.reader((line.replace('\0', '') for line in fh), delimiter='\t', quoting=csv.QUOTE_NONE)
        hdr = next(rd)
        ix = {k: hdr.index(k) for k in ('code', 'product_name', 'brands', 'countries_en', 'serving_size', 'serving_quantity',
                                        'data_quality_errors_tags', 'unique_scans_n', 'energy-kcal_100g', 'energy-kj_100g',
                                        'proteins_100g', 'carbohydrates_100g', 'fat_100g', 'fiber_100g', 'sugars_100g',
                                        'sodium_100g', 'saturated-fat_100g')}
        n = len(hdr)
        for r in rd:
            seen += 1
            if len(r) < n:
                continue
            g = lambda k: r[ix[k]]
            countries = {c.strip() for c in g('countries_en').split(',')}
            if not countries & (TOTAL_CARB | AVAILABLE_CARB) or g('data_quality_errors_tags'):
                continue
            code, name = g('code').strip(), g('product_name').strip()
            if not re.fullmatch(r'\d{8,14}', code) or not english(name) or '\ufffd' in name + g('brands') + g('serving_size'):
                continue
            # Imports count when they're sold only in these countries; products sold mostly elsewhere
            # (whose scans would otherwise crowd out local ones) don't.
            if not LOCAL_PREFIX.match(code) and not countries <= (TOTAL_CARB | AVAILABLE_CARB):
                continue
            kcal = f(g('energy-kcal_100g'))
            if kcal is None and f(g('energy-kj_100g')) is not None:
                kcal = f(g('energy-kj_100g')) / KJ_PER_KCAL
            p, c, fat, fib = f(g('proteins_100g')), f(g('carbohydrates_100g')), f(g('fat_100g')), f(g('fiber_100g'))
            if None in (kcal, p, c, fat):
                continue
            if not countries & TOTAL_CARB and fib:
                c += fib
            implied = 4 * p + 4 * c + 9 * fat
            if kcal > 25 and abs(kcal - implied) > 0.2 * kcal:
                continue
            brand = title(g('brands').split(',')[0]) if g('brands').strip() else ''
            nm = title(name)
            desc = f'{brand} {nm}' if brand and not nm.lower().startswith(brand.lower()) else nm
            sod = f(g('sodium_100g'))
            rec = row(f'off:{code}', OFF, desc[:110], kcal, p, fat, c, fib, f(g('sugars_100g')), None if sod is None else sod * 1000,
                      f(g('saturated-fat_100g')))
            if not rec:
                continue
            scans = f(g('unique_scans_n')) or 0
            sq = f(g('serving_quantity'))
            ss = g('serving_size').strip()[:40]
            label = ss if re.match(r'(1 )?(serving|portion)', ss, re.I) else f'1 serving ({ss})' if ss else '1 serving'
            portion = [label, round(sq, 1)] if sq and 2 <= sq <= 2000 else None
            key = desc.lower()
            if key not in best or scans > best[key][0]:
                best[key] = (scans, rec, portion)
    chosen = sorted(best.values(), key=lambda x: -x[0])[:limit]
    foods = [x[1] for x in chosen]
    portions = {x[1][0]: [x[2]] for x in chosen if x[2]}
    meta = {
        'sources': ['Open Food Facts, https://world.openfoodfacts.org (Open Database License; contents under Database Contents License)'],
        'per': '100 g (or 100 ml for drinks, as labelled)',
        'fields': ['id', 'src', 'description', 'kcal', 'protein_g', 'fat_g', 'carb_g', 'fiber_g', 'sugar_g', 'sodium_mg', 'satfat_g'],
        'notes': f'The {len(foods):,} most-scanned products made in or sold only in the US, Canada, UK, Ireland, Australia or New Zealand, with complete, '
                 'consistent label values. Carbohydrate is total carbohydrate (fibre added for products sold only where labels give available carbohydrate).',
    }
    out.write_text(json.dumps({'meta': meta, 'foods': foods, 'portions': portions}, ensure_ascii=False, separators=(',', ':')))
    print(f'read {seen:,} rows, {len(best):,} distinct usable products; wrote {out}: {len(foods):,} foods, {out.stat().st_size / 1e6:.2f} MB', file=sys.stderr)


if __name__ == '__main__':
    main()
