const DEEZER_IMAGE_HOST = "cdn-images.dzcdn.net";
const DEEZER_PREVIEW_HOST = "cdnt-preview.dzcdn.net";
const DEEZER_CHART_COUNTRIES = new Set(["ie", "br", "jo", "au", "ca", "mt", "nz", "es", "gb", "us"]);
const DAILY_TRACKS_CACHE_VERSION = 1;
const REEF_CHART_LIMIT = 50;
const ALLOWED_API_ORIGINS = new Set(["https://rafaelsimor.github.io"]);
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function isAllowedImageUrl(url) {
  return url.protocol === "https:"
    && url.hostname === DEEZER_IMAGE_HOST
    && !url.port
    && !url.username
    && !url.password
    && url.pathname.startsWith("/images/cover/");
}

function textResponse(message, status) {
  return new Response(message, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

function jsonResponse(data, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    headers: {
      "Cache-Control": maxAge > 0 ? `public, max-age=${maxAge}` : "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function addApiCorsHeaders(response, request) {
  const headers = new Headers(response.headers);
  const vary = headers.get("Vary");
  headers.set("Vary", vary ? `${vary}, Origin` : "Origin");

  const origin = request.headers.get("Origin");
  if (origin && ALLOWED_API_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  } else {
    headers.delete("Access-Control-Allow-Origin");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function apiPreflightResponse(request) {
  const headers = new Headers({
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
  });
  const origin = request.headers.get("Origin");
  if (origin && ALLOWED_API_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  headers.set("Vary", "Origin");
  return new Response(null, { status: 204, headers });
}

function hashSeed(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seed) {
  let state = seed;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

async function handleAlbumsRequest(request, env) {
  if (request.method !== "GET") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: {
        "Allow": "GET",
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  const requestUrl = new URL(request.url);
  const country = requestUrl.searchParams.get("country") || "ie";
  if (!DEEZER_CHART_COUNTRIES.has(country)) {
    return textResponse("Unsupported chart country.", 400);
  }

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const cacheTtl = Math.ceil((Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  ) - now.getTime()) / 1000);
  const cacheUrl = new URL(request.url);
  cacheUrl.search = "";
  cacheUrl.searchParams.set("country", country);
  cacheUrl.searchParams.set("date", today);
  cacheUrl.searchParams.set("limit", String(REEF_CHART_LIMIT));
  cacheUrl.searchParams.set("version", String(DAILY_TRACKS_CACHE_VERSION));
  const cacheKey = new Request(cacheUrl, { method: "GET" });
  let cache;
  try {
    cache = caches.default;
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      return cachedResponse;
    }
  } catch (error) {
    console.error("Unable to read the album response cache:", error);
  }

  let chartResponse;
  if (env.USE_REEF_API === "true") {
    if (typeof env.reefapikey !== "string" || env.reefapikey.length === 0) {
      console.error("The Reef API key is not configured.");
      return textResponse("The album service is not configured.", 500);
    }

    chartResponse = await fetch("https://api.reefapi.com/deezer/v1/chart", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.reefapikey,
      },
      body: JSON.stringify({
        country,
        type: "tracks",
        limit: REEF_CHART_LIMIT,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!chartResponse.ok) {
      console.error(`Unable to load the Reef chart: ${chartResponse.status}`);
      return textResponse("Unable to load the music chart.", 502);
    }
  } else {
    const chartUrl = new URL("/data/sample_chart.json", request.url);
    chartResponse = await env.ASSETS.fetch(new Request(chartUrl));
    if (!chartResponse.ok) {
      console.error(`Unable to load the sample chart: ${chartResponse.status}`);
      return textResponse("Unable to load the sample chart.", 500);
    }
  }

  const chart = await chartResponse.json();
  const chartTracks = Array.isArray(chart.data)
    ? chart.data
    : env.USE_REEF_API === "true" && Array.isArray(chart.data?.results)
      ? chart.data.results
      : null;
  if (!Array.isArray(chartTracks)) {
    console.error("The chart has an invalid format.");
    return textResponse("The chart has an invalid format.", 502);
  }

  const tracks = chartTracks.filter((track) =>
    typeof track.album?.title === "string"
    && typeof track.album.cover_medium === "string"
    && typeof track.album.cover_big === "string"
    && typeof track.artist?.name === "string"
  );

  if (tracks.length < 12) {
    console.error("The chart contains fewer than 12 tracks with album and artist details.");
    return textResponse("The chart must contain at least 12 tracks with album and artist details.", 502);
  }

  const random = createSeededRandom(hashSeed(`${today}-${country}-${REEF_CHART_LIMIT}`));
  for (let index = tracks.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(random() * (index + 1));
    [tracks[index], tracks[randomIndex]] = [tracks[randomIndex], tracks[index]];
  }

  const dailyTracks = tracks.slice(0, 12);
  const gameVersion = `${DAILY_TRACKS_CACHE_VERSION}:${REEF_CHART_LIMIT}:${dailyTracks.map((track) => track.id).join(",")}`;
  const response = jsonResponse({ data: dailyTracks, gameVersion }, cacheTtl);
  try {
    await cache.put(cacheKey, response.clone());
  } catch (error) {
    console.error("Unable to write the album response cache:", error);
  }
  return response;
}

async function handlePreviewRequest(request) {
  if (request.method !== "GET") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: {
        "Allow": "GET",
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  const trackId = new URL(request.url).searchParams.get("id");
  if (!trackId || !/^[1-9]\d*$/.test(trackId) || !Number.isSafeInteger(Number(trackId))) {
    return textResponse("Provide a valid track ID.", 400);
  }

  const trackResponse = await fetch(`https://api.deezer.com/track/${trackId}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!trackResponse.ok) {
    console.error(`Unable to refresh the track preview: ${trackResponse.status}`);
    return textResponse("Unable to load the track preview.", 502);
  }

  const track = await trackResponse.json();
  if (typeof track.preview !== "string" || track.preview.length === 0) {
    return textResponse("The track does not have a preview available.", 404);
  }

  let previewUrl;
  try {
    previewUrl = new URL(track.preview);
  } catch {
    console.error("Deezer returned an invalid track preview URL.");
    return textResponse("The track preview URL is invalid.", 502);
  }

  if (previewUrl.protocol !== "https:" || previewUrl.hostname !== DEEZER_PREVIEW_HOST || previewUrl.port) {
    console.error("Deezer returned an unsupported track preview URL.");
    return textResponse("The track preview URL is unsupported.", 502);
  }

  return new Response(null, {
    status: 302,
    headers: {
      "Cache-Control": "no-store",
      "Location": previewUrl.toString(),
    },
  });
}

async function handleImageRequest(request) {
  const requestUrl = new URL(request.url);
  const imageUrlParameter = requestUrl.searchParams.get("url");

  if (!imageUrlParameter || imageUrlParameter.length > 2048) {
    return textResponse("Provide a valid image URL.", 400);
  }

  let upstreamUrl;
  try {
    upstreamUrl = new URL(imageUrlParameter);
  } catch {
    return textResponse("Provide a valid image URL.", 400);
  }

  if (!isAllowedImageUrl(upstreamUrl)) {
    return textResponse("Only Deezer album cover images are supported.", 400);
  }

  let upstreamResponse;
  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    upstreamResponse = await fetch(upstreamUrl, {
      method: request.method,
      headers: {
        Referer: "https://www.deezer.com/",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      cf: {
        cacheEverything: true,
        cacheTtl: 86400,
      },
    });

    if (![301, 302, 303, 307, 308].includes(upstreamResponse.status)) {
      break;
    }

    const location = upstreamResponse.headers.get("Location");
    if (!location || redirectCount === MAX_REDIRECTS) {
      return textResponse("The image provider returned an invalid redirect.", 502);
    }

    upstreamUrl = new URL(location, upstreamUrl);
    if (!isAllowedImageUrl(upstreamUrl)) {
      return textResponse("The image provider redirected to an unsupported host.", 502);
    }
  }

  if (!upstreamResponse.ok) {
    return textResponse(`The image provider returned status ${upstreamResponse.status}.`, 502);
  }

  const contentType = upstreamResponse.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    return textResponse("The image provider returned an unsupported content type.", 502);
  }

  const contentLength = Number(upstreamResponse.headers.get("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_SIZE) {
    return textResponse("The image provider returned an oversized image.", 502);
  }

  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=86400",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });

  if (request.method === "HEAD") {
    await upstreamResponse.body?.cancel();
    return new Response(null, { status: 200, headers });
  }

  if (!upstreamResponse.body) {
    return textResponse("The image provider returned an empty response.", 502);
  }

  const reader = upstreamResponse.body.getReader();
  const chunks = [];
  let imageSize = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    imageSize += value.byteLength;
    if (imageSize > MAX_IMAGE_SIZE) {
      await reader.cancel();
      return textResponse("The image provider returned an oversized image.", 502);
    }

    chunks.push(value);
  }

  const image = new Uint8Array(imageSize);
  let offset = 0;
  for (const chunk of chunks) {
    image.set(chunk, offset);
    offset += chunk.byteLength;
  }

  headers.set("Content-Length", String(image.byteLength));
  return new Response(image, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);

    if (requestUrl.pathname === "/api/albums") {
      if (request.method === "OPTIONS") {
        return apiPreflightResponse(request);
      }

      try {
        return addApiCorsHeaders(await handleAlbumsRequest(request, env), request);
      } catch (error) {
        console.error("Unable to load album samples:", error);
        return addApiCorsHeaders(textResponse("Unable to load album samples.", 500), request);
      }
    }

    if (requestUrl.pathname === "/api/preview") {
      if (request.method === "OPTIONS") {
        return apiPreflightResponse(request);
      }

      try {
        return addApiCorsHeaders(await handlePreviewRequest(request), request);
      } catch (error) {
        console.error("Unable to load the track preview:", error);
        return addApiCorsHeaders(textResponse("Unable to load the track preview.", 500), request);
      }
    }

    if (requestUrl.pathname !== "/image") {
      return env.ASSETS.fetch(request);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed.", {
        status: 405,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Allow": "GET, HEAD, OPTIONS",
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    try {
      return await handleImageRequest(request);
    } catch (error) {
      console.error("Image proxy request failed:", error);
      return textResponse("Unable to fetch the image.", 502);
    }
  },
};
