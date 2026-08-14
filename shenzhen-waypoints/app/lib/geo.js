// Projects real-world coordinates onto the hand-illustrated map, using the
// exact same equirectangular-ish projection (and the same bounding box) that
// was used to trace the district shapes in app/markup.js. Keep these numbers
// in lockstep with that build step — they are not independently tunable.
const MAP_BOUNDS = {
  minLon: 113.721453,
  maxLon: 114.665344,
  minLat: 22.412638,
  maxLat: 22.911749,
};
const KM_PER_DEG_LON = 102.72526420522821; // 111.32 * cos(latMid), latMid ~= 22.66°N
const KM_PER_DEG_LAT = 111;
const PX_PER_KM = 11.344714556894079;
const VIEWBOX_W = 1100;
const VIEWBOX_H = 640; // matches the <svg viewBox="0 0 1100 640"> in markup.js

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

// lat/lng (WGS84) -> {x, y} as a percentage of the map container, matching
// the coordinate space pins already use (pin.style.left = x + "%").
export function projectLatLng(lat, lng) {
  const svgX = (lng - MAP_BOUNDS.minLon) * KM_PER_DEG_LON * PX_PER_KM;
  const svgY = (MAP_BOUNDS.maxLat - lat) * KM_PER_DEG_LAT * PX_PER_KM;
  return {
    x: clamp((svgX / VIEWBOX_W) * 100, 2, 98),
    y: clamp((svgY / VIEWBOX_H) * 100, 2, 98),
  };
}

// ---- BD-09 (Baidu's coordinate system) -> WGS84 ----
// Baidu offsets coordinates twice: once for the general China obfuscation
// (GCJ-02) and once more on top of that (BD-09). This is the standard public
// two-step inverse used to undo both. Precision here (a few meters) is far
// tighter than we need for placing a pin on a hand-drawn diagram.
const X_PI = (Math.PI * 3000.0) / 180.0;
const PI = Math.PI;
const EARTH_A = 6378245.0;
const EARTH_EE = 0.00669342162296594323;

function bd09ToGcj02(bdLng, bdLat) {
  const x = bdLng - 0.0065;
  const y = bdLat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return [z * Math.cos(theta), z * Math.sin(theta)];
}

function outOfChina(lng, lat) {
  return !(lng > 73.66 && lng < 135.05 && lat > 3.86 && lat < 53.55);
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}
function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

function gcj02ToWgs84(lng, lat) {
  if (outOfChina(lng, lat)) return [lng, lat];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EARTH_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((EARTH_A * (1 - EARTH_EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((EARTH_A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lng - dLng, lat - dLat];
}

export function bd09ToWgs84(bdLng, bdLat) {
  const [gcjLng, gcjLat] = bd09ToGcj02(bdLng, bdLat);
  const [wgsLng, wgsLat] = gcj02ToWgs84(gcjLng, gcjLat);
  return { lat: wgsLat, lng: wgsLng };
}

// Best-effort: pull lat/lng straight out of a pasted Baidu Maps URL, when the
// link format carries them. Shortened share links (j.map.baidu.com/...)
// don't expose coordinates in the URL itself, so this returns null for those
// — the caller should fall back to geocoding the typed address instead.
export function extractBaiduCoords(rawUrl) {
  if (!rawUrl) return null;
  let url;
  try { url = decodeURIComponent(rawUrl); } catch (e) { url = rawUrl; }

  // location=lat,lng  (marker / place-search style links)
  let m = url.match(/[?&]location=(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  if (m) return bd09ToWgs84(parseFloat(m[2]), parseFloat(m[1]));

  // @lng,lat,zoom  (poi / map view links)
  m = url.match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  if (m) return bd09ToWgs84(parseFloat(m[1]), parseFloat(m[2]));

  // separate lat=..&lng=.. / lon=.. params, either order
  const latM = url.match(/[?&]lat=(-?\d{1,3}\.\d+)/);
  const lngM = url.match(/[?&](?:lng|lon)=(-?\d{1,3}\.\d+)/);
  if (latM && lngM) return bd09ToWgs84(parseFloat(lngM[1]), parseFloat(latM[1]));

  return null;
}

// Google Maps coordinates are plain WGS84 already — no offset/conversion
// needed, unlike Baidu's. Best-effort, like extractBaiduCoords: returns null
// (not a throw) when the URL doesn't carry coordinates, so callers can fall
// back to resolveShortLink() or address geocoding.
export function extractGoogleCoords(rawUrl) {
  if (!rawUrl) return null;
  let url;
  try { url = decodeURIComponent(rawUrl); } catch (e) { url = rawUrl; }

  // !3d{lat}!4d{lng} — the specific POI marker Google embeds for a named
  // place, more precise than the map-view center below when both are present.
  let m = url.match(/!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };

  // @lat,lng,zoom — the current map view center
  m = url.match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };

  // ?q=lat,lng or &query=lat,lng
  m = url.match(/[?&](?:q|query)=(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };

  return null;
}

// Mobile "Share" buttons (Google and Baidu both) usually hand out a
// shortened link with no coordinates in it — the real URL only exists after
// following the redirect, which the browser can't do cross-origin. Detects
// the known short-link hosts so the caller knows to ask the server to
// resolve it (see app/api/resolve-link).
const SHORT_LINK_RE = /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|j\.map\.baidu\.com)\//i;
export function isShortMapLink(rawUrl) {
  return !!rawUrl && SHORT_LINK_RE.test(rawUrl.trim());
}
