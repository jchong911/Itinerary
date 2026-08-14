import { bd09ToWgs84 } from "../../lib/geo";

// Geocodes an address/place name to {lat, lng} (WGS84). Tries Baidu Maps
// first when an AK is configured — it has a much better Chinese POI/address
// database — and falls back to OpenStreetMap's Nominatim (no key needed)
// if Baidu isn't configured or doesn't find a match. Both calls happen
// server-side: Baidu's AK never reaches the browser, and Nominatim's usage
// policy wants a real identifying User-Agent that only a server can send
// reliably.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  if (!q) {
    return Response.json({ results: [] });
  }

  const baiduResult = await tryBaidu(q);
  if (baiduResult) {
    return Response.json({ results: [baiduResult], source: "baidu" });
  }

  const osmResults = await tryNominatim(q);
  return Response.json({ results: osmResults, source: "osm" });
}

async function tryBaidu(q) {
  const ak = process.env.BAIDU_MAPS_AK;
  if (!ak) return null;

  const params = new URLSearchParams({
    address: q,
    city: "深圳市",
    output: "json",
    ak,
  });

  let res;
  try {
    res = await fetch(`https://api.map.baidu.com/geocoding/v3/?${params.toString()}`);
  } catch (err) {
    return null; // network hiccup — fall through to Nominatim rather than fail the whole lookup
  }
  if (!res.ok) return null;

  let data;
  try {
    data = await res.json();
  } catch (err) {
    return null;
  }

  // status 0 = success. Non-zero covers a bad/quota-exceeded AK, no match,
  // etc. — all treated the same way: quietly fall back to Nominatim.
  if (data.status !== 0 || !data.result || !data.result.location) return null;

  const { lng, lat } = data.result.location; // Baidu's default coordtype is BD-09
  const wgs = bd09ToWgs84(lng, lat);

  const confident = data.result.precise === 1 && (data.result.confidence ?? 0) >= 60;
  const level = data.result.level ? " · " + data.result.level : "";
  const label = q + level + (confident ? "" : " (approximate match)");

  return { label, lat: wgs.lat, lng: wgs.lng };
}

async function tryNominatim(q) {
  const params = new URLSearchParams({
    format: "json",
    q,
    limit: "5",
    "accept-language": "zh,en",
    // Shenzhen's bounding box (lonMin,latMax,lonMax,latMin) — the same box
    // the illustrated map's districts were projected from — keeps results
    // relevant instead of matching a same-named street somewhere else.
    viewbox: "113.72,22.91,114.67,22.41",
    bounded: "1",
  });

  let res;
  try {
    res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      headers: {
        "User-Agent": "ShenzhenWaypoints/1.0 (personal trip-planning app)",
      },
    });
  } catch (err) {
    return [];
  }
  if (!res.ok) return [];

  const data = await res.json();
  return data.map((d) => ({
    label: d.display_name,
    lat: parseFloat(d.lat),
    lng: parseFloat(d.lon),
  }));
}
