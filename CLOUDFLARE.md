# Run and deploy Babydle with Cloudflare Workers

The Worker in `server.js` serves the page's album API and proxies Deezer cover
images. Wrangler serves the static files from `public/`: the page is in
`public/index.html`, with its CSS, JavaScript, and images organized into
subfolders. `public/.assetsignore` limits the deployed assets to those files.
The `USE_REEF_API` Worker variable controls whether album data comes from Reef
or the bundled `public/data/sample_chart.json`; it is set to `"false"` by
default.

## Run locally

From the project folder, install dependencies once:

```sh
npm install
```

Start the local Worker:

```sh
npm start
```

Open **http://127.0.0.1:8787/** in your browser. Do not open
`public/index.html` directly as a `file://` URL. If you do, the page displays a
link back to the local server instead of attempting an unsupported
`file:///api/albums` request.
The page requests its 12 daily album samples from `/api/albums` and loads
covers through `/image`, both served by the Worker on the same origin. Track
previews are requested through `/api/preview?id=...`; the Worker fetches a
fresh Deezer preview URL when playback starts because bundled preview URLs
expire.

With the default setting, local development uses the bundled sample chart and
does not need a Reef API key. To use Reef locally, change `USE_REEF_API` to
`"true"` in `wrangler.jsonc` and configure the key in the ignored `.dev.vars`
file. Copy the `reefapikey` value from your local `secrets.json` into this
file; do not expose it in browser code or commit it:

```text
reefapikey="your Reef API key"
```

The page requests its 12 daily album samples from `/api/albums`. Reef mode
fetches the selected country's chart; static mode uses the bundled chart. For
example:
**http://127.0.0.1:8787/api/albums?country=ie**.

After changing `USE_REEF_API`, restart `npm start` for the change to take effect.

## Deploy to Cloudflare

1. Install Node.js 20 or newer and run `npm install` in the project folder.
2. Sign in:

   ```sh
   npx wrangler login
   ```

3. Deploy the Worker and its static assets:

   ```sh
   npm run deploy
   ```

4. To enable Reef for the deployed Worker, change `USE_REEF_API` to `"true"`
   in `wrangler.jsonc`, configure the Worker secret, then deploy again:

   ```sh
   npx wrangler secret put reefapikey
   npm run deploy
   ```

   Enter the key when prompted. Keep it out of source files and deployed
   assets. To disable Reef and return to the static chart, set `USE_REEF_API`
   to `"false"` in `wrangler.jsonc` and deploy again. The default configuration
   is disabled.

5. Open the URL printed by Wrangler, usually:

   ```text
   https://babydle-image-proxy.YOUR_SUBDOMAIN.workers.dev/
   ```

The page and API should use the same Worker domain so the relative `/api/albums`
and `/image` requests reach the Worker. If you want to keep the page on a
different static host, its image and API endpoints must instead be configured
to use the Worker domain, and that site's origin must be allowed for API
requests.

To check a deployed API, open
`https://babydle-image-proxy.YOUR_SUBDOMAIN.workers.dev/api/albums`.
