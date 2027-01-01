const WEATHER_COM_KEYS = [
  'e1aa57273efe4f23aa57273efe0f23ae',
  '6532d6454b8aa370768e63d6ba5a832e',
  'e1f10a1e78da46f5b10a1e78da96f525'
];
const MSN_KEY = 'j5i4gDqHL6nGYwx5wi5kRhXjtf2c5qgFX9fzfk0TOo';
const MSN_APP_ID = '9e21380c-ff19-4c78-b4ea-19558e93a5d3';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
      const keys = env.WEATHER_COM_KEY ? [env.WEATHER_COM_KEY, ...WEATHER_COM_KEYS] : WEATHER_COM_KEYS;
      const opts = {
        headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
        cf: { cacheTtl: 120, cacheEverything: true }
      };
      let lastStatuses = [];
      for (const key of keys) {
        const qs = `geocode=${coords.lat},${coords.lon}&units=e&language=en-US&format=json&apiKey=${encodeURIComponent(key)}`;
        const [obsRes, hourlyRes, dailyRes] = await Promise.all([
          fetch(`https://api.weather.com/v3/wx/observations/current?${qs}`, opts),
          fetch(`https://api.weather.com/v3/wx/forecast/hourly/2day?${qs}`, opts),
          fetch(`https://api.weather.com/v3/wx/forecast/daily/15day?${qs}`, opts)
        ]);
        lastStatuses = [obsRes.status, hourlyRes.status, dailyRes.status];
        if (obsRes.ok || hourlyRes.ok || dailyRes.ok) {
          const [obs, hourly, daily] = await Promise.all([
            obsRes.ok ? obsRes.json() : null,
            hourlyRes.ok ? hourlyRes.json() : null,
            dailyRes.ok ? dailyRes.json() : null
          ]);
          return new Response(JSON.stringify({ obs, hourly, daily }), { headers: WEATHER_COM_HEADERS });
        }
      }
      return new Response(
        JSON.stringify({ error: 'Upstream weather.com error', status: lastStatuses }),
        { status: 502, headers: JSON_HEADERS }
      );
    }

    if (url.pathname === '/api/msn') {
      const coords = parseCoords(url);
      if (!coords) return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      const key = env.MSN_KEY || MSN_KEY;
      const baseQs = `apikey=${encodeURIComponent(key)}&ocid=msftweather&cm=en-us&it=web&scn=ANON&units=F&appId=${MSN_APP_ID}&wrapodata=false&cuthour=true&region=us&market=en-us&locale=en-us&lat=${coords.lat}&lon=${coords.lon}`;
      const opts = {
        headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
        cf: { cacheTtl: 300, cacheEverything: true }
      };
      let res = await fetch(`https://assets.msn.com/service/weather/overview?${baseQs}&days=15`, opts);
      if (!res.ok) {
        res = await fetch(`https://assets.msn.com/service/weather/overview?${baseQs}&days=10`, opts);
      }
      if (!res.ok) {
        return new Response(JSON.stringify({ error: 'Upstream MSN error', status: res.status }), { status: 502, headers: JSON_HEADERS });
      }
      return new Response(await res.text(), { headers: JSON_HEADERS });
    }

    return env.ASSETS.fetch(request);
  }
};
