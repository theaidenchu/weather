const WEATHER_COM_KEYS = [
  'e1f10a1e78da46f5b10a1e78da96f525',
  '6532d6454b8aa370768e63d6ba5a832e'
];
const MSN_DEFAULT_KEY = '0QfOX3Vn51YCzitbLaRkTTBadtWpgTN8NZLW0C1SEM';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300'
};

function parseCoords(url) {
  const lat = parseFloat(url.searchParams.get('lat'));
  const lon = parseFloat(url.searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat: lat.toFixed(4), lon: lon.toFixed(4) };
}

async function fetchJsonSafe(target, headers) {
  const res = await fetch(target, {
    headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA, ...headers },
    cf: { cacheTtl: 300, cacheEverything: true }
  });
  if (!res.ok) return { ok: false, status: res.status, data: null };
  try {
    return { ok: true, status: res.status, data: await res.json() };
  } catch {
    return { ok: false, status: 502, data: null };
  }
}

async function handleWeatherCom(coords, env) {
  const keys = env.WEATHER_COM_KEY ? [env.WEATHER_COM_KEY, ...WEATHER_COM_KEYS] : WEATHER_COM_KEYS;
  const headers = { Referer: 'https://weather.com/', Origin: 'https://weather.com' };
  let lastStatuses = [];

  for (const key of keys) {
    const qs = `geocode=${coords.lat},${coords.lon}&units=e&language=en-US&format=json&apiKey=${encodeURIComponent(key)}`;
    const [obs, hourly, daily15] = await Promise.all([
      fetchJsonSafe(`https://api.weather.com/v3/wx/observations/current?${qs}`, headers),
      fetchJsonSafe(`https://api.weather.com/v3/wx/forecast/hourly/2day?${qs}`, headers),
      fetchJsonSafe(`https://api.weather.com/v3/wx/forecast/daily/15day?${qs}`, headers)
    ]);

    let daily = daily15;
    if (!daily.ok) {
      daily = await fetchJsonSafe(`https://api.weather.com/v3/wx/forecast/daily/5day?${qs}`, headers);
    }

    lastStatuses = [obs.status, hourly.status, daily.status];
    if (hourly.ok || daily.ok) {
      return new Response(
        JSON.stringify({ obs: obs.data, hourly: hourly.data, daily: daily.data }),
        { headers: JSON_HEADERS }
      );
    }
  }

  return new Response(
    JSON.stringify({ error: 'Upstream weather.com error', status: lastStatuses }),
    { status: 502, headers: JSON_HEADERS }
  );
}

async function handleMsn(coords, env) {
  const key = env.MSN_KEY || MSN_DEFAULT_KEY;
  const qs = `apikey=${encodeURIComponent(key)}&ocid=ansmsweather&cm=en-us&lat=${coords.lat}&lon=${coords.lon}&units=F&days=15&hourly=true`;
  const headers = { Referer: 'https://www.msn.com/', Origin: 'https://www.msn.com' };
  const endpoints = [
    `https://api.msn.com/weather/overview?${qs}`,
    `https://assets.msn.com/service/Weather/Overview?${qs}`
  ];

  const statuses = [];
  for (const target of endpoints) {
    const res = await fetch(target, {
      headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA, ...headers },
      cf: { cacheTtl: 300, cacheEverything: true }
    });
    statuses.push(res.status);
    if (res.ok) {
      return new Response(await res.text(), { headers: JSON_HEADERS });
    }
  }

  return new Response(
    JSON.stringify({ error: 'Upstream MSN error', status: statuses }),
    { status: 502, headers: JSON_HEADERS }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/weathercom') {
      const coords = parseCoords(url);
      if (!coords) return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      return handleWeatherCom(coords, env);
    }

    if (url.pathname === '/api/msn') {
      const coords = parseCoords(url);
      if (!coords) return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      return handleMsn(coords, env);
    }

    return env.ASSETS.fetch(request);
  }
};
