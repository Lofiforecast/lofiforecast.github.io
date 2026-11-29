#!/usr/bin/env python3
"""Build world-forecast.json from MET Norway Locationforecast (same cities as make_world_weekly)."""
import datetime as dt, json, time
from zoneinfo import ZoneInfo
from pathlib import Path
import requests

# Keep in sync with world-weather/make_world_weekly.py CITIES (tour order).
CITIES = [
    ('hongkong', 'Hong Kong', 'Hong Kong SAR', 22.3022, 114.1742, 'Asia/Hong_Kong'),
    ('taipei', 'Taipei', 'Taiwan', 25.0330, 121.5654, 'Asia/Taipei'),
    ('seoul', 'Seoul', 'South Korea', 37.5665, 126.9780, 'Asia/Seoul'),
    ('tokyo', 'Tokyo', 'Japan', 35.6762, 139.6503, 'Asia/Tokyo'),
    ('sydney', 'Sydney', 'Australia', -33.8688, 151.2093, 'Australia/Sydney'),
    ('losangeles', 'Los Angeles', 'USA', 34.0522, -118.2437, 'America/Los_Angeles'),
    ('chicago', 'Chicago', 'USA', 41.8781, -87.6298, 'America/Chicago'),
    ('newyork', 'New York', 'USA', 40.7128, -74.0060, 'America/New_York'),
    ('mexicocity', 'Mexico City', 'Mexico', 19.4326, -99.1332, 'America/Mexico_City'),
    ('saopaulo', 'São Paulo', 'Brazil', -23.5505, -46.6333, 'America/Sao_Paulo'),
    ('london', 'London', 'United Kingdom', 51.5072, -0.1276, 'Europe/London'),
    ('paris', 'Paris', 'France', 48.8566, 2.3522, 'Europe/Paris'),
    ('berlin', 'Berlin', 'Germany', 52.5200, 13.4050, 'Europe/Berlin'),
    ('rome', 'Rome', 'Italy', 41.9028, 12.4964, 'Europe/Rome'),
    ('istanbul', 'Istanbul', 'Türkiye', 41.0082, 28.9784, 'Europe/Istanbul'),
    ('moscow', 'Moscow', 'Russia', 55.7558, 37.6173, 'Europe/Moscow'),
    ('cairo', 'Cairo', 'Egypt', 30.0444, 31.2357, 'Africa/Cairo'),
    ('johannesburg', 'Johannesburg', 'South Africa', -26.2041, 28.0473, 'Africa/Johannesburg'),
    ('dubai', 'Dubai', 'United Arab Emirates', 25.2048, 55.2708, 'Asia/Dubai'),
    ('delhi', 'New Delhi', 'India', 28.6139, 77.2090, 'Asia/Kolkata'),
    ('bangkok', 'Bangkok', 'Thailand', 13.7563, 100.5018, 'Asia/Bangkok'),
    ('singapore', 'Singapore', 'Singapore', 1.3521, 103.8198, 'Asia/Singapore'),
    ('beijing', 'Beijing', 'China', 39.9042, 116.4074, 'Asia/Shanghai'),
    ('shanghai', 'Shanghai', 'China', 31.2304, 121.4737, 'Asia/Shanghai'),
]
# Optional plan-trip extras not on the World Weather tour (kept for search richness).
EXTRAS = [
    ('vancouver', 'Vancouver', 'Canada', 49.2827, -123.1207, 'America/Vancouver'),
    ('miami', 'Miami', 'USA', 25.7617, -80.1918, 'America/New_York'),
    ('buenosaires', 'Buenos Aires', 'Argentina', -34.6037, -58.3816, 'America/Argentina/Buenos_Aires'),
]
SEVERITY = ['clearsky', 'fair', 'partlycloudy', 'cloudy', 'fog', 'lightrainshowers', 'lightrain',
            'rainshowers', 'rain', 'heavyrainshowers', 'heavyrain', 'lightsleetshowers', 'lightsleet',
            'sleetshowers', 'sleet', 'heavysleetshowers', 'heavysleet', 'lightsnowshowers', 'lightsnow',
            'snowshowers', 'snow', 'heavysnowshowers', 'heavysnow']
UA = 'LofiForecastHK/1.0 (+https://www.youtube.com/@LofiForecastHK; templestweather@gmail.com)'

def sym_base(code):
    if not code: return None
    for suf in ('_day', '_night', '_polartwilight'):
        if code.endswith(suf): return code[:-len(suf)]
    return code

def sym_text(code):
    b = sym_base(code)
    if b is None: return '–'
    fixed = {'clearsky': 'Clear', 'fair': 'Fair', 'partlycloudy': 'Partly cloudy', 'cloudy': 'Cloudy', 'fog': 'Fog'}
    if b in fixed: return fixed[b]
    thunder = b.endswith('andthunder')
    core = b[:-len('andthunder')] if thunder else b
    lvl = 'Light ' if core.startswith('light') else 'Heavy ' if core.startswith('heavy') else ''
    core = core[5:] if core.startswith(('light', 'heavy')) else core
    showers = core.endswith('showers')
    kind = core[:-7] if showers else core
    s = (lvl + ((kind + ' showers') if showers and kind != 'rain' else 'showers' if showers else kind)).strip()
    s = s[0].upper() + s[1:]
    return s + (' & thunder' if thunder else '')

def parse_t(s):
    return dt.datetime.strptime(s, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=dt.timezone.utc)

def met_get(lat, lon):
    lat, lon = round(lat, 4), round(lon, 4)
    url = 'https://api.met.no/weatherapi/locationforecast/2.0/compact'
    for attempt in range(4):
        r = requests.get(url, params=dict(lat=f'{lat:.4f}', lon=f'{lon:.4f}'),
                         headers={'User-Agent': UA}, timeout=60)
        if r.status_code == 429:
            time.sleep(5 * (attempt + 1)); continue
        r.raise_for_status()
        return r.json(), r.url
    r.raise_for_status()

def summarize(body, tzname, n_days=16):
    tz = ZoneInfo(tzname)
    ts = body['properties']['timeseries']
    temps, precip_1h, precip_6h, syms = {}, {}, {}, {}
    now_local = dt.datetime.now(tz).date()
    for e in ts:
        t = parse_t(e['time']); d = e['data']; lt = t.astimezone(tz); day = lt.date()
        T = d.get('instant', {}).get('details', {}).get('air_temperature')
        if T is not None: temps.setdefault(day, []).append(T)
        n1 = d.get('next_1_hours') or {}
        n6 = d.get('next_6_hours') or {}
        a1 = (n1.get('details') or {}).get('precipitation_amount')
        a6 = (n6.get('details') or {}).get('precipitation_amount')
        if a1 is not None: precip_1h[day] = precip_1h.get(day, 0) + a1
        elif a6 is not None: precip_6h[day] = precip_6h.get(day, 0) + a6
        if 6 <= lt.hour <= 14:
            code = (d.get('next_12_hours') or d.get('next_6_hours') or {}).get('summary', {}).get('symbol_code')
            if code: syms.setdefault(day, []).append(code)
    days = []
    for i in range(n_days):
        day = now_local + dt.timedelta(days=i)
        if day not in temps: continue
        codes = syms.get(day) or []
        best, best_rank = None, -1
        for c in codes:
            b = sym_base(c) or ''
            rank = 100 if 'thunder' in b else (SEVERITY.index(b) if b in SEVERITY else 3)
            if rank > best_rank: best_rank, best = rank, c
        precip = precip_1h.get(day)
        if precip is None: precip = precip_6h.get(day)
        days.append({
            'date': day.isoformat(),
            'high_c': round(max(temps[day])),
            'low_c': round(min(temps[day])),
            'condition': sym_text(best),
            'symbol': best,
            'precip_mm': round(precip, 1) if precip is not None else None,
        })
    first = ts[0]['data']
    cur_t = first.get('instant', {}).get('details', {}).get('air_temperature')
    cur_sym = (first.get('next_1_hours') or first.get('next_6_hours') or first.get('next_12_hours') or {}).get('summary', {}).get('symbol_code')
    return {
        'temp_c': round(cur_t) if cur_t is not None else None,
        'condition': sym_text(cur_sym),
        'symbol': cur_sym,
        'days': days,
        'today': days[0] if days else None,
    }

def main():
    out_path = Path('/workspace/weather-channel/web/site/world-forecast.json')
    all_cities = CITIES + EXTRAS
    ww_ids = {c[0] for c in CITIES}
    out = {
        'source': 'MET Norway Locationforecast 2.0 (compact), api.met.no; CC BY 4.0 / NLOD; credit "Weather data: MET Norway"',
        'endpoint': 'https://api.met.no/weatherapi/locationforecast/2.0/compact',
        'fetched_utc': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'week_label': '2–8 Nov 2026',
        'youtube': 'https://youtu.be/drZhTsdXt_g',
        'video': 'https://lofiforecast.github.io/lofi-forecast-media/videos/world-weather/2026-11-02/world-weather-week-2026-11-02.mp4',
        'poster': 'https://lofiforecast.github.io/lofi-forecast-media/videos/world-weather/2026-11-02/thumb.jpg',
        'ww_ids': [c[0] for c in CITIES],
        'cities': [],
    }
    for i, (key, name, country, lat, lon, tz) in enumerate(all_cities):
        print(f'[{i+1}/{len(all_cities)}] {name}', flush=True)
        body, url = met_get(lat, lon)
        summary = summarize(body, tz, n_days=16)
        out['cities'].append({
            'id': key, 'name': name, 'country': country,
            'lat': lat, 'lon': lon, 'tz': tz, 'ww': key in ww_ids,
            **summary,
        })
        if i < len(all_cities) - 1:
            time.sleep(1.0)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2))
    print('wrote', out_path, 'n=', len(out['cities']))
    for c in out['cities']:
        t = c.get('today') or {}
        print(f"  {c['name']}: now {c.get('temp_c')}° {c.get('condition')} | hi/lo {t.get('high_c')}/{t.get('low_c')}")

if __name__ == '__main__':
    main()
