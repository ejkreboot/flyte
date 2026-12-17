"""
Generate facade and foliage source pictures with an image model on OpenRouter into gen/ (git-ignored);
build_assets.py turns them into the shipped textures. The key comes from OPENROUTER_API_KEY in ../.env.
  python3 gen_assets.py [name ...]      (existing pictures are kept; delete one to make it again)
"""
import base64, json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "gen")
KEY = next(l.split("=", 1)[1].strip() for l in open(os.path.join(HERE, "..", ".env")) if l.startswith("OPENROUTER_API_KEY="))
MODEL = "google/gemini-nano-banana-2.1"
WALL = ("Photorealistic architectural texture photograph for a 3D game: perfectly flat, straight-on orthographic elevation of {}. "
        "The wall fills the entire square frame edge to edge; no sky, no ground, no perspective, no people, no vehicles, no text, no signs, no logos. "
        "Soft even overcast light, no cast shadows. All lines exactly horizontal and vertical, regular repeating bays so the left and right edges tile seamlessly. Realistic weathering, natural muted colours.")
TREE = ("Photograph of a single complete {}, whole tree visible from the base to the top, centred, seen straight from the side at eye level from far away, soft even daylight, "
        "natural muted colours, realistic irregular silhouette. Isolated on a perfectly uniform solid pure magenta (#FF00FF) background. No ground, no shadow, no grass, no text.")
P = {
 "terminal": WALL.format("a modern airport terminal wall, exactly two storeys tall: upper storey full-height blue-grey glass curtain wall with slim white aluminium mullions in 8 equal bays, lower storey light grey metal panels with a few service doors and louvres"),
 "hangar": WALL.format("a huge aircraft maintenance hangar wall: pale grey vertical ribbed metal cladding, tall sliding door panels in the lower two thirds with small window strips, streaks of dirt"),
 "garage": WALL.format("a multi-storey concrete parking garage, exactly 4 identical storeys, each with a precast concrete spandrel band and a dark open gap above it, slim concrete columns in 4 equal bays, dim car shapes inside"),
 "office": WALL.format("a 1980s Californian office building, exactly 4 identical storeys, beige precast concrete panels with rows of dark tinted recessed windows, 8 equal bays"),
 "industrial": WALL.format("a single-storey tilt-up concrete warehouse in off-white paint, 4 equal panels with vertical joints, two grey roll-up loading dock doors, one steel door, a few high windows, light water stains"),
 "industrial2": WALL.format("a single-storey light industrial building with tan corrugated metal cladding, 4 equal bays, one large roll-up door, one personnel door, small louvre vents, slight rust and dirt"),
 "glass": WALL.format("a contemporary high-rise curtain wall, exactly 8 identical storeys and 8 identical bays, blue-grey reflective glass with thin dark mullions, subtle differences in reflection and blinds between panes"),
 "stone": WALL.format("a 1920s high-rise, exactly 8 identical storeys and 8 identical bays, pale limestone piers with recessed double-hung windows"),
 "ribbon": WALL.format("a 1970s concrete high-rise, exactly 8 identical storeys, horizontal light concrete spandrels alternating with dark continuous ribbon windows"),
 "brick": WALL.format("a brick apartment building, exactly 8 identical storeys and 8 identical bays, red-brown brick with white-framed windows"),
 "apartment": WALL.format("a three-storey Californian stucco apartment building, exactly 3 storeys, cream stucco, aluminium sliding windows and small balconies, 4 equal bays"),
 "houses_a": WALL.format("a row of exactly 4 attached two-storey 1950s San Francisco Peninsula stucco houses side by side, each with a garage door below and a wide picture window above, each house a different muted pastel colour (cream, pale blue, pale green, beige)"),
 "houses_b": WALL.format("a row of exactly 4 attached single-storey 1960s Californian ranch houses side by side, each with a garage door, a front door and one window, stucco and wood siding in white, tan, grey and light yellow"),
 "houses_side": WALL.format("the plain side wall of a suburban house, off-white stucco with light stains and exactly 4 small evenly spaced aluminium windows in one horizontal row"),
 "tree_euc": TREE.format("mature blue gum eucalyptus tree with open grey-green crown"),
 "tree_oak": TREE.format("coast live oak with a broad dense dark green crown"),
 "tree_cypress": TREE.format("Monterey cypress with dark green layered crown"),
 "tree_pine": TREE.format("Monterey pine with irregular conical dark green crown"),
 "tree_street": TREE.format("round-crowned small suburban street tree, medium green"),
 "shrub": TREE.format("coyote brush shrub, low and wide, dusty olive green"),
}
def make(n):
    fn = os.path.join(OUT, n + ".png")
    if os.path.exists(fn): return 0
    body = {"model": MODEL, "modalities": ["image", "text"], "messages": [{"role": "user", "content": P[n]}], "image_config": {"aspect_ratio": "1:1"}, "usage": {"include": True}, "max_tokens": 8000}
    rq = urllib.request.Request("https://openrouter.ai/api/v1/chat/completions", json.dumps(body).encode(), {"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    try: d = json.load(urllib.request.urlopen(rq, timeout=240))
    except urllib.error.HTTPError as e: print(n, "HTTP", e.code, e.read()[:300]); return 0
    m = d["choices"][0]["message"]; im = m.get("images") or []
    c = d.get("usage", {}).get("cost", 0) or 0
    if not im: print(n, "no image:", str(m.get("content"))[:200]); return c
    open(fn, "wb").write(base64.b64decode(im[0]["image_url"]["url"].split(",", 1)[1])); print(n, f"${c:.3f}", flush=True); return c
if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with ThreadPoolExecutor(1) as ex: print(f"total ${sum(ex.map(make, sys.argv[1:] or P)):.2f}")
