"""Flag eBay + local Facebook Marketplace listings priced well under CollectrBrief's weekly-mover median.
Run: python scripts/deal_scan.py [--ratio 0.7] [--miles 45]   (prints one deal per line; empty = none)
FB half drives the local Chrome on :9222 (logged-in session; saved Marketplace location must be 32428/60mi).
shortcut: FB radius menu has no 45, so it searches 60 and filters by distance here; upgrade = none needed.
"""
import argparse, base64, json, math, re, time, urllib.parse, urllib.request
from pathlib import Path
import websocket

ZIP = "32428"
CACHE = Path(__file__).with_name("geo_cache.json")
ENV = Path.home() / "AppData/Local/hermes/.env"
UA = {"User-Agent": "collectrbrief-deal-scan/1.0"}


def get(url, **kw):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={**UA, **kw.pop("headers", {})}, **kw), timeout=30))


def miles(a, b):
    p = math.pi / 180
    h = math.sin((b[0] - a[0]) * p / 2) ** 2 + math.cos(a[0] * p) * math.cos(b[0] * p) * math.sin((b[1] - a[1]) * p / 2) ** 2
    return 3959 * 2 * math.asin(math.sqrt(h))


def geocode(place, cache):
    if place not in cache:
        time.sleep(1.1)  # Nominatim: max 1 req/s
        r = get("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + urllib.parse.quote(place))
        cache[place] = [float(r[0]["lat"]), float(r[0]["lon"])] if r else None
        CACHE.write_text(json.dumps(cache))
    return cache[place]


def fb_listings(query):
    tab = get("http://127.0.0.1:9222/json/new?about:blank", method="PUT")
    ws = websocket.create_connection(tab["webSocketDebuggerUrl"], timeout=60)
    n = [0]

    def cmd(method, **params):
        n[0] += 1
        ws.send(json.dumps({"id": n[0], "method": method, "params": params}))
        while (m := json.loads(ws.recv())).get("id") != n[0]:
            pass
        return m["result"]

    try:
        cmd("Page.navigate", url="https://www.facebook.com/marketplace/search?deliveryMethod=local_pick_up&exact=false&query=" + urllib.parse.quote(query))
        time.sleep(6)
        for _ in range(2):
            cmd("Runtime.evaluate", expression="window.scrollBy(0, 4000)")
            time.sleep(2)
        js = "[...document.querySelectorAll('a[href*=\"/marketplace/item/\"]')].map(a=>({href:a.href.split('?')[0],t:a.innerText.split('\\n').filter(Boolean)}))"
        return cmd("Runtime.evaluate", expression=js, returnByValue=True)["result"]["value"]
    finally:
        ws.close()
        urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:9222/json/close/{tab['id']}", headers=UA))


def parse_card(c):
    """FB card text = price(s), title, city. Returns (price, title, city) or None."""
    t = c["t"]
    prices = [x for x in t if re.fullmatch(r"\$[\d,]+(\.\d\d)?", x)]
    rest = [x for x in t if x not in prices and x != "Just listed"]
    if not prices or len(rest) < 2:
        return None
    return float(prices[0][1:].replace(",", "")), rest[0], rest[-1]


def ebay_listings(query, token, max_price):
    q = urllib.parse.urlencode({"q": query, "limit": 50, "filter": f"buyingOptions:{{FIXED_PRICE}},price:[1..{max_price}],priceCurrency:USD"})
    d = get("https://api.ebay.com/buy/browse/v1/item_summary/search?" + q, headers={"Authorization": "Bearer " + token})
    return [(float(i["price"]["value"]), i["title"], i["itemWebUrl"].split("?")[0]) for i in d.get("itemSummaries", [])]


def ebay_token():
    env = dict(re.findall(r"^(\w+)=(\S+)", ENV.read_text(encoding="utf8"), re.M))
    auth = base64.b64encode(f"{env['EBAY_APP_ID']}:{env['EBAY_CERT_ID']}".encode()).decode()
    body = urllib.parse.urlencode({"grant_type": "client_credentials", "scope": "https://api.ebay.com/oauth/api_scope"}).encode()
    return get("https://api.ebay.com/identity/v1/oauth2/token", data=body, headers={"Authorization": "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded"})["access_token"]


SEEN = Path(__file__).with_name("seen.json")
seen = set(json.loads(SEEN.read_text())) if SEEN.exists() else set()


def emit(line, url):
    """Print each listing once across runs so cron alerts don't repeat."""
    if url.split("?")[0] not in seen:
        seen.add(url.split("?")[0])
        SEEN.write_text(json.dumps(sorted(seen)))
        print(line)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ratio", type=float, default=0.6)
    ap.add_argument("--miles", type=float, default=45)
    a = ap.parse_args()
    movers = get("https://collectrbrief-api.onrender.com/api/public/weekly-movers")["movers"]
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    z = get("https://api.zippopotam.us/us/" + ZIP)["places"][0]
    home = [float(z["latitude"]), float(z["longitude"])]
    token = ebay_token()
    for m in movers:
        med = m["trend"]["median"]
        cap = med * a.ratio
        # the eBay listing must be the graded card the comp is about, so require the keywords' tokens in the title
        need = [w.lower() for w in m["keywords"].split()]
        # comps are English/base-card medians: drop Japanese etc. (wrong comp) and shill/placeholder titles
        bad = re.compile(r"japan|jp|chinese|korean|indonesia|lot|read desc|chance|break|custom|fan made", re.I)
        ok = lambda title: all(w in title.lower() for w in need) and not bad.search(title)
        try:
            for p, title, url in ebay_listings(m["keywords"], token, cap):
                if ok(title) and p >= med * 0.25:
                    emit(f"EBAY  ${p:.0f} (comp ${med:.0f}) {title[:70]} {url}", url)
        except Exception as e:
            print("EBAY ERR", m["label"], e)
        try:
            for c in fb_listings(m["keywords"]):
                card = parse_card(c)
                if not card or card[0] > cap or card[0] < med * 0.25 or not ok(card[1]):
                    continue
                loc = geocode(card[2] if "," in card[2] else card[2] + ", FL", cache)
                d = miles(home, loc) if loc else None
                if d is not None and d <= a.miles:
                    emit(f"FB    ${card[0]:.0f} (comp ${med:.0f}) {card[1][:60]} | {card[2]} {d:.0f}mi {c['href']}", c["href"])
        except Exception as e:
            print("FB ERR", m["label"], e)


if __name__ == "__main__":
    assert parse_card({"t": ["$280", "$299", "Pokemon Gengar PSA 10", "Panama City, FL"]}) == (280.0, "Pokemon Gengar PSA 10", "Panama City, FL")
    assert 0 < miles([30.78, -85.54], [30.16, -85.66]) < 50  # Chipley -> Panama City ~ 43mi
    main()
