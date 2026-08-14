// Follows a shortened map-share link (Google's maps.app.goo.gl/goo.gl/maps,
// Baidu's j.map.baidu.com) server-side and returns where it lands. Browsers
// can't do this themselves for a cross-origin redirect, so this small proxy
// exists purely to unblock that — it does not fetch arbitrary URLs.
const ALLOWED_HOSTS = ["maps.app.goo.gl", "goo.gl", "g.co", "j.map.baidu.com"];

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const raw = (searchParams.get("url") || "").trim();
  if (!raw) return Response.json({ finalUrl: null });

  let parsed;
  try {
    parsed = new URL(raw);
  } catch (err) {
    return Response.json({ finalUrl: null, error: "Not a valid URL." }, { status: 400 });
  }
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.includes(parsed.hostname)) {
    return Response.json({ finalUrl: null, error: "Unsupported link host." }, { status: 400 });
  }

  try {
    const res = await fetch(parsed.toString(), {
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ShenzhenWaypointsLinkResolver/1.0)" },
    });
    return Response.json({ finalUrl: res.url || null });
  } catch (err) {
    return Response.json({ finalUrl: null, error: "Couldn't resolve that link." }, { status: 502 });
  }
}
