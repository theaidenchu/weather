Skyline Weather — Free Cloudflare Workers Deployment (Clean *.workers.dev Subdomain)

1. Unzip this folder and open a terminal inside it.
2. Install Wrangler once (requires Node.js):
     npm install -g wrangler
3. Log into your free Cloudflare account:
     wrangler login
4. Deploy:
     wrangler deploy

Cloudflare will print your live URL, e.g.:
  https://skyline-weather.<your-subdomain>.workers.dev

Bookmark that URL. It serves both the UI and the /api/weathercom, /api/msn, and /api/alerts (NWS) JSON proxies
with edge caching (100,000 free requests/day).

Optional: To override the Weather.com or MSN API key later without editing code:
  wrangler secret put WEATHER_COM_KEY
  wrangler secret put MSN_KEY
