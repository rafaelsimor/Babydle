const clueDialog = document.querySelector(".clue-dialog");
const dialogArtwork = clueDialog.querySelector(".dialog-artwork");
const dialogTitle = clueDialog.querySelector("#dialog-title");
const dialogDescription = clueDialog.querySelector("#dialog-description");
const albumTiles = Array.from(document.querySelectorAll(".album-link"));
const countrySelector = document.querySelector(".country-selector select");
const loadError = document.querySelector(".load-error");
const loadErrorMessage = loadError.querySelector(".load-error-message");
const localServerLink = loadError.querySelector(".local-server-link");

const requestedCountry = new URLSearchParams(window.location.search).get("country");
if (Array.from(countrySelector.options).some((option) => option.value === requestedCountry)) {
  countrySelector.value = requestedCountry;
}

countrySelector.addEventListener("change", () => {
  const pageUrl = new URL(window.location.href);
  pageUrl.searchParams.set("country", countrySelector.value);
  window.location.assign(pageUrl);
});

async function loadMusicClues() {
  if (window.location.protocol === "file:") {
    loadErrorMessage.textContent = "Open this page through the local server to load album samples: ";
    localServerLink.hidden = false;
    loadError.hidden = false;
    return;
  }

  const response = await fetch(`/api/albums?country=${encodeURIComponent(countrySelector.value)}`);
  if (!response.ok) {
    throw new Error(`Album request failed with status ${response.status}`);
  }

  const result = await response.json();
  const tracks = result.data;

  if (!Array.isArray(tracks) || tracks.length < 12) {
    throw new Error("The album endpoint must return at least 12 samples.");
  }

  albumTiles.forEach((tile, index) => {
    const track = tracks[index];
    const image = tile.querySelector("img");
    const description = `${track.album.title} by ${track.artist.name}`;

    const tileImageUrl = new URL("/image", window.location.origin);
    tileImageUrl.searchParams.set("url", track.album.cover_medium);
    image.src = tileImageUrl.toString();
    image.alt = `Album cover: ${description}`;
    tile.setAttribute("aria-label", `Show album details for ${description}`);

    tile.addEventListener("click", (event) => {
      event.preventDefault();
      const dialogImageUrl = new URL("/image", window.location.origin);
      dialogImageUrl.searchParams.set("url", track.album.cover_big);
      dialogArtwork.src = dialogImageUrl.toString();
      dialogArtwork.alt = `Album cover: ${description}`;
      dialogTitle.textContent = track.album.title;
      dialogDescription.textContent = track.artist.name;
      clueDialog.showModal();
    });
  });
}

loadMusicClues().catch((error) => {
  console.error("Unable to load music clues.", error);
  loadErrorMessage.textContent = "Unable to load the music clues. Please check the local server and reload the page.";
  loadError.hidden = false;
});

clueDialog.querySelectorAll(".dialog-close, .dialog-action").forEach((button) => {
  button.addEventListener("click", () => clueDialog.close());
});

clueDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && clueDialog.open) {
    clueDialog.close();
  }
});

clueDialog.addEventListener("click", (event) => {
  if (event.target === clueDialog) {
    clueDialog.close();
  }
});
