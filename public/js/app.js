const clueDialog = document.querySelector(".clue-dialog");
const dialogArtwork = clueDialog.querySelector(".dialog-artwork");
const dialogTitle = clueDialog.querySelector("#dialog-title");
const dialogDescription = clueDialog.querySelector("#dialog-description");
const dialogAction = clueDialog.querySelector(".dialog-action");
const dialogResult = clueDialog.querySelector(".dialog-result");
const dialogAnswer = clueDialog.querySelector(".dialog-answer");
const albumTiles = Array.from(document.querySelectorAll(".album-link"));
const playButton = document.querySelector(".play-link");
const countrySelector = document.querySelector(".country-selector select");
const loadError = document.querySelector(".load-error");
const loadErrorMessage = loadError.querySelector(".load-error-message");
const localServerLink = loadError.querySelector(".local-server-link");
let activePreview = null;

function reportGuessStorageError(error) {
  console.error("Unable to persist today's guess.", error);
  loadErrorMessage.textContent = "Your guess could not be saved on this device.";
  loadError.hidden = false;
}

const requestedCountry = new URLSearchParams(window.location.search).get("country");
if (Array.from(countrySelector.options).some((option) => option.value === requestedCountry)) {
  countrySelector.value = requestedCountry;
}

countrySelector.addEventListener("change", () => {
  const pageUrl = new URL(window.location.href);
  pageUrl.searchParams.set("country", countrySelector.value);
  window.location.assign(pageUrl);
});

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

function setPlayButtonPlaying(isPlaying) {
  const icon = playButton.querySelector("span");
  icon.className = isPlaying ? "stop-icon" : "play-icon";
  playButton.setAttribute("aria-label", isPlaying ? "Stop preview" : "Play preview");
}

function stopPreview() {
  if (!activePreview) {
    return;
  }

  activePreview.pause();
  activePreview.currentTime = 0;
  activePreview = null;
  setPlayButtonPlaying(false);
}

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

  const today = new Date().toISOString().slice(0, 10);
  let dailyGuessState = { date: today, countries: {} };
  try {
    const savedState = window.localStorage.getItem("babydle-guesses");
    if (savedState) {
      const parsedState = JSON.parse(savedState);
      if (parsedState.date === today) {
        if (!parsedState.countries || typeof parsedState.countries !== "object" || Array.isArray(parsedState.countries)) {
          throw new Error("Saved guess data has an invalid format.");
        }
        dailyGuessState = parsedState;
      }
    }
  } catch (error) {
    reportGuessStorageError(error);
  }

  const seededRandom = createSeededRandom(hashSeed(`${today}-${countrySelector.value}-preview`));
  const previewTrack = tracks[Math.floor(seededRandom() * 4)];
  const answerTrackIndex = tracks.findIndex((track) => track.album.id === previewTrack.album.id);

  if (Number.isSafeInteger(previewTrack.id) && previewTrack.id > 0) {
    playButton.addEventListener("click", async () => {
      if (activePreview) {
        stopPreview();
        return;
      }

      const audio = new Audio(`/api/preview?id=${encodeURIComponent(previewTrack.id)}`);
      activePreview = audio;
      setPlayButtonPlaying(true);
      audio.addEventListener("ended", () => {
        if (activePreview === audio) {
          stopPreview();
        }
      });

      try {
        await audio.play();
      } catch (error) {
        if (activePreview !== audio) {
          return;
        }
        stopPreview();
        console.error("Unable to play the music preview.", error);
        loadErrorMessage.textContent = "Unable to play this track preview. Please try again.";
        loadError.hidden = false;
      }
    });
    playButton.disabled = false;
  } else {
    console.error("The selected track does not have a valid ID for preview lookup.");
    loadErrorMessage.textContent = "The selected track preview is unavailable.";
    loadError.hidden = false;
  }

  const savedGuess = dailyGuessState.countries[countrySelector.value];
  let submittedGuess = savedGuess
    && Number.isSafeInteger(savedGuess.trackIndex)
    && savedGuess.trackIndex >= 0
    && savedGuess.trackIndex < tracks.length
    && typeof savedGuess.isCorrect === "boolean"
    ? { track: tracks[savedGuess.trackIndex], isCorrect: savedGuess.isCorrect }
    : null;

  const markGuessResult = (tile, description, isCorrect) => {
    const result = isCorrect ? "correct" : "incorrect";
    tile.classList.toggle("is-correct", isCorrect);
    tile.classList.toggle("is-incorrect", !isCorrect);
    const answerLabel = tile.classList.contains("is-answer") ? "; correct answer" : "";
    tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}; ${result} guess${answerLabel}`);
  };

  const showSubmittedGuess = () => {
    const { isCorrect } = submittedGuess;
    const answerImage = dialogAnswer.querySelector("img");
    const answerImageUrl = new URL("/image", window.location.origin);
    answerImageUrl.searchParams.set("url", previewTrack.album.cover_medium);

    answerImage.src = answerImageUrl.toString();
    answerImage.alt = `Correct album cover: ${previewTrack.album.title}`;
    dialogAnswer.querySelector(".dialog-answer-intro").textContent = isCorrect
      ? "You're right! It's "
      : "The correct song was ";
    dialogAnswer.querySelector(".dialog-answer-song").textContent = previewTrack.title;
    dialogAnswer.querySelector(".dialog-answer-by").textContent = " by ";
    dialogAnswer.querySelector(".dialog-answer-artist").textContent = previewTrack.artist.name;
    dialogAnswer.querySelector(".dialog-answer-from").textContent = " from ";
    dialogAnswer.querySelector(".dialog-answer-album").textContent = previewTrack.album.title;
    dialogResult.textContent = isCorrect ? "hit!" : "miss!";
    dialogResult.classList.toggle("is-correct", isCorrect);
    dialogAnswer.classList.toggle("is-correct", isCorrect);
    dialogAction.hidden = true;
    dialogResult.hidden = false;
    dialogAnswer.hidden = false;
  };

  albumTiles.forEach((tile, index) => {
    const track = tracks[index];
    const image = tile.querySelector("img");
    const description = `${track.album.title} by ${track.artist.name}`;

    const tileImageUrl = new URL("/image", window.location.origin);
    tileImageUrl.searchParams.set("url", track.album.cover_medium);
    image.src = tileImageUrl.toString();
    image.alt = `Album cover: ${description}`;
    tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}`);

    if (submittedGuess) {
      tile.classList.add("has-submitted-guess");
      if (index === answerTrackIndex) {
        tile.classList.add("is-answer");
        tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}; correct answer`);
      }

      if (submittedGuess.track === track) {
        markGuessResult(tile, description, submittedGuess.isCorrect);
      }
    }

    tile.addEventListener("click", (event) => {
      event.preventDefault();
      const selectedArtworkUrl = new URL("/image", window.location.origin);
      selectedArtworkUrl.searchParams.set("url", track.album.cover_big);
      dialogArtwork.src = selectedArtworkUrl.toString();
      dialogArtwork.alt = `Selected album cover: ${track.album.title}`;
      dialogTitle.textContent = track.album.title;
      dialogDescription.textContent = track.artist.name;
      dialogAction.hidden = Boolean(submittedGuess);
      dialogResult.hidden = true;
      dialogAnswer.hidden = true;
      dialogResult.classList.remove("is-correct");
      dialogAnswer.classList.remove("is-correct");

      dialogAction.onclick = () => {
        const isCorrect = track.album.id === previewTrack.album.id;
        submittedGuess = {
          track,
          isCorrect
        };
        albumTiles.forEach((albumTile, tileIndex) => {
          albumTile.classList.add("has-submitted-guess");
          if (tileIndex === answerTrackIndex) {
            albumTile.classList.add("is-answer");
            const answerTrack = tracks[tileIndex];
            albumTile.setAttribute(
              "aria-label",
              `Guess this album for the loaded song: ${answerTrack.album.title} by ${answerTrack.artist.name}; correct answer`
            );
          }
        });
        markGuessResult(tile, description, isCorrect);
        dailyGuessState.countries[countrySelector.value] = { trackIndex: index, isCorrect };
        try {
          window.localStorage.setItem("babydle-guesses", JSON.stringify(dailyGuessState));
        } catch (error) {
          reportGuessStorageError(error);
        }
        showSubmittedGuess();
      };
      clueDialog.showModal();
    });
  });
}

loadMusicClues().catch((error) => {
  console.error("Unable to load music clues.", error);
  loadErrorMessage.textContent = "Unable to load the music clues. Please check the local server and reload the page.";
  loadError.hidden = false;
});

clueDialog.querySelector(".dialog-close").addEventListener("click", () => clueDialog.close());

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
