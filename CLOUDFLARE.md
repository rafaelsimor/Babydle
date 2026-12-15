# Run and deploy Babydle with Cloudflare Workers

The Worker in `server.js` serves the page's album-sample API and proxies
Deezer cover images. Wrangler serves the static files from `public/`: the page
is in `public/index.html`, with its CSS, JavaScript, images, and sample chart
organized into subfolders. `public/.assetsignore` limits the deployed assets to
those files.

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
The page requests its 12 random album samples from `/api/albums` and loads
covers through `/image`, both served by the Worker on the same origin.

You can check the album API directly at **http://127.0.0.1:8787/api/albums**.
It should return JSON with 12 sampled tracks. The source chart is
`public/data/sample_chart.json`.

If you already had `npm start` running when you changed `server.js` or
`wrangler.jsonc`, stop it with Ctrl+C and run `npm start` again.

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

4. Open the URL printed by Wrangler, usually:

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
