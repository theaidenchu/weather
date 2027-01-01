const WEATHER_COM_KEY = 'e1f10a1e78da46f5b10a1e78da96f525';
const MSN_KEY = '0QfOX3Vn51YCzitbLaRkTTBadtWpgTN8NZLW0C1SEM';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300'
};
const WEATHER_COM_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=120'
};

function parseCoords(url) {
  const lat = parseFloat(url.searchParams.get('lat'));
  const lon = parseFloat(url.searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat: lat.toFixed(4), lon: lon.toFixed(4) };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/weathercom') {
      const coords = parseCoords(url);
      if (!coords) return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      const key = env.WEATHER_COM_KEY || WEATHER_COM_KEY;
      const qs = `geocode=${coords.lat},${coords.lon}&units=e&language=en-US&format=json&apiKey=${encodeURIComponent(key)}`;
      const opts = { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' }, cf: { cacheTtl: 120, cacheEverything: true } };

      const [obsRes, hourlyRes, dailyRes] = await Promise.all([
        fetch(`https://api.weather.com/v3/wx/observations/current?${qs}`, opts),
        fetch(`https://api.weather.com/v3/wx/forecast/hourly/2day?${qs}`, opts),
        fetch(`https://api.weather.com/v3/wx/forecast/daily/15day?${qs}`, opts)
      ]);
      if (!obsRes.ok || !hourlyRes.ok || !dailyRes.ok) {
        return new Response(
          JSON.stringify({ error: 'Upstream weather.com error', status: [obsRes.status, hourlyRes.status, dailyRes.status] }),
          { status: 502, headers: JSON_HEADERS }
        );
      }
      const [obs, hourly, daily] = await Promise.all([obsRes.json(), hourlyRes.json(), dailyRes.json()]);
      return new Response(JSON.stringify({ obs, hourly, daily }), { headers: WEATHER_COM_HEADERS });
    }

    if (url.pathname === '/api/msn') {
      const coords = parseCoords(url);
      if (!coords) return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      const key = env.MSN_KEY || MSN_KEY;
      const target = `https://api.msn.com/weather/overview?apikey=${encodeURIComponent(key)}&ocid=ansmsweather&cm=en-us&lat=${coords.lat}&lon=${coords.lon}&units=F&days=15&hourly=true`;
      const res = await fetch(target, {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!res.ok) {
        return new Response(JSON.stringify({ error: 'Upstream MSN error', status: res.status }), { status: 502, headers: JSON_HEADERS });
      }
      return new Response(await res.text(), { headers: JSON_HEADERS });
    }

    return env.ASSETS.fetch(request);
  }
};
