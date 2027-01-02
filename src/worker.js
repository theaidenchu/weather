/**
 * Skyline Weather — Cloudflare Worker API Proxy & SPA Asset Server
 *
 * Routes:
 *   GET /api/weathercom?lat=<lat>&lon=<lon>&view=hourly|daily
 *       Proxies Weather.com v3 current observations + 2-day hourly and/or 15-day daily.
 *       Rotates through fallback keys (optional `WEATHER_COM_KEY` secret takes priority).
 *       Edge-cached for 30s.
 *
 *   GET /api/msn?lat=<lat>&lon=<lon>
 *       Proxies MSN Weather overview (current + hourly + 15-day daily, falling back to 10-day).
 *       Optional `MSN_KEY` secret overrides the default key. Edge-cached for 60s.
 *
 *   GET /api/alerts?lat=<lat>&lon=<lon>
 *       Proxies National Weather Service (api.weather.gov) active alerts for a US point.
 *       Returns `{ features: [], unsupported: true }` on 400/404 (outside US coverage).
 *       Edge-cached for 120s.
 *
 *   GET /*
 *       Serves static SPA assets from `./public` via the `ASSETS` binding.
 */

const WEATHER_COM_KEYS = [
  'e1aa57273efe4f23aa57273efe0f23ae',
  '6532d6454b8aa370768e63d6ba5a832e',
  'e1f10a1e78da46f5b10a1e78da96f525'
];

const MSN_API_KEY = 'j5i4gDqHL6nGYwx5wi5kRhXjtf2c5qgFX9fzfk0TOo';
const MSN_APP_ID = '9e21380c-ff19-4c78-b4ea-19558e93a5d3';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60'
};

const WEATHER_COM_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=30'
};

const ALERTS_HEADERS = {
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

    // -------------------------------------------------------------------------
    // 1. Weather.com v3 Proxy (current obs + hourly/2day and/or daily/15day)
    // -------------------------------------------------------------------------
    if (url.pathname === '/api/weathercom') {
      const coords = parseCoords(url);
      if (!coords) {
        return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      }
      const view = url.searchParams.get('view'); // 'hourly' | 'daily' | null
      const keys = env.WEATHER_COM_KEY ? [env.WEATHER_COM_KEY, ...WEATHER_COM_KEYS] : WEATHER_COM_KEYS;
      const opts = {
        headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
        cf: { cacheTtl: 30, cacheEverything: true }
      };

      let lastStatuses = [];
      for (const key of keys) {
        const qs = `geocode=${coords.lat},${coords.lon}&units=e&language=en-US&format=json&apiKey=${encodeURIComponent(key)}`;
        const obsPromise = fetch(`https://api.weather.com/v3/wx/observations/current?${qs}`, opts);
        const hourlyPromise = view === 'daily'
          ? Promise.resolve(null)
          : fetch(`https://api.weather.com/v3/wx/forecast/hourly/2day?${qs}`, opts);
        const dailyPromise = view === 'hourly'
          ? Promise.resolve(null)
          : fetch(`https://api.weather.com/v3/wx/forecast/daily/15day?${qs}`, opts);

        const [obsRes, hourlyRes, dailyRes] = await Promise.all([obsPromise, hourlyPromise, dailyPromise]);
        lastStatuses = [
          obsRes ? obsRes.status : null,
          hourlyRes ? hourlyRes.status : null,
          dailyRes ? dailyRes.status : null
        ];

        if ((obsRes && obsRes.ok) || (hourlyRes && hourlyRes.ok) || (dailyRes && dailyRes.ok)) {
          const [obs, hourly, daily] = await Promise.all([
            obsRes && obsRes.ok ? obsRes.json() : null,
            hourlyRes && hourlyRes.ok ? hourlyRes.json() : null,
            dailyRes && dailyRes.ok ? dailyRes.json() : null
          ]);
          return new Response(JSON.stringify({ obs, hourly, daily }), { headers: WEATHER_COM_HEADERS });
        }
      }

      return new Response(
        JSON.stringify({ error: 'Upstream weather.com error', status: lastStatuses }),
        { status: 502, headers: JSON_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // 2. MSN Weather Overview Proxy (current + hourly + 15d/10d daily)
    // -------------------------------------------------------------------------
    if (url.pathname === '/api/msn') {
      const coords = parseCoords(url);
      if (!coords) {
        return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      }
      const key = env.MSN_KEY || MSN_API_KEY;
      const headers = {
        Accept: 'application/json',
        'User-Agent': BROWSER_UA,
        Origin: 'https://www.msn.com',
        Referer: 'https://www.msn.com/'
      };

      let lastStatus = 0;
      for (const days of [15, 10]) {
        const target =
          `https://assets.msn.com/service/weather/overview` +
          `?apikey=${encodeURIComponent(key)}` +
          `&ocid=msftweather&cm=en-us&it=web&scn=ANON&units=F` +
          `&appId=${MSN_APP_ID}&wrapodata=false&days=${days}` +
          `&region=us&market=en-us&locale=en-us` +
          `&lat=${coords.lat}&lon=${coords.lon}`;

        const res = await fetch(target, {
          headers,
          cf: { cacheTtl: 60, cacheEverything: true }
        });
        lastStatus = res.status;
        if (res.ok) {
          return new Response(await res.text(), { headers: JSON_HEADERS });
        }
      }

      return new Response(
        JSON.stringify({ error: 'Upstream MSN error', status: lastStatus }),
        { status: 502, headers: JSON_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // 3. National Weather Service (NWS) Active Alerts Proxy (US points only)
    // -------------------------------------------------------------------------
    if (url.pathname === '/api/alerts') {
      const coords = parseCoords(url);
      if (!coords) {
        return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      }
      const target = `https://api.weather.gov/alerts/active?point=${coords.lat},${coords.lon}&status=actual`;
      try {
        const res = await fetch(target, {
          headers: {
            Accept: 'application/geo+json',
            'User-Agent': 'SkylineWeather/1.0 (https://skyline-weather.local)'
          },
          cf: { cacheTtl: 120, cacheEverything: true }
        });
        if (res.status === 400 || res.status === 404) {
          return new Response(JSON.stringify({ features: [], unsupported: true }), {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=300'
            }
          });
        }
        if (res.ok) {
          return new Response(await res.text(), { headers: ALERTS_HEADERS });
        }
        return new Response(
          JSON.stringify({ error: 'Upstream NWS error', status: res.status }),
          { status: 502, headers: JSON_HEADERS }
        );
      } catch (_) {
        return new Response(
          JSON.stringify({ error: 'Upstream NWS fetch failed' }),
          { status: 502, headers: JSON_HEADERS }
        );
      }
    }

    // -------------------------------------------------------------------------
    // 4. Open-Meteo Air Quality Proxy (central US EPA AQI + pollutants, cached 5m)
    // -------------------------------------------------------------------------
    if (url.pathname === '/api/aqi') {
      const coords = parseCoords(url);
      if (!coords) {
        return new Response(JSON.stringify({ error: 'Invalid lat/lon' }), { status: 400, headers: JSON_HEADERS });
      }
      const target =
        `https://air-quality-api.open-meteo.com/v1/air-quality` +
        `?latitude=${coords.lat}&longitude=${coords.lon}` +
        `&current=us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide` +
        `&hourly=us_aqi&forecast_days=2&timezone=auto`;
      try {
        const res = await fetch(target, {
          headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
          cf: { cacheTtl: 300, cacheEverything: true }
        });
        if (res.ok) {
          return new Response(await res.text(), {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=300'
            }
          });
        }
        return new Response(
          JSON.stringify({ error: 'Upstream AQI error', status: res.status }),
          { status: 502, headers: JSON_HEADERS }
        );
      } catch (_) {
        return new Response(
          JSON.stringify({ error: 'Upstream AQI fetch failed' }),
          { status: 502, headers: JSON_HEADERS }
        );
      }
    }

    return env.ASSETS.fetch(request);
  }
};
