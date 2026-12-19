const clueDialog = document.querySelector(".clue-dialog");
const dialogArtwork = clueDialog.querySelector(".dialog-artwork");
const dialogTitle = clueDialog.querySelector("#dialog-title");
const dialogDescription = clueDialog.querySelector("#dialog-description");
const dialogAction = clueDialog.querySelector(".dialog-action");
const dialogResult = clueDialog.querySelector(".dialog-result");
const dialogAnswerHeading = clueDialog.querySelector(".dialog-answer-heading");
const dialogAnswer = clueDialog.querySelector(".dialog-answer");
const roundColumns = Array.from(document.querySelectorAll(".game-board > .column"));
const countrySelector = document.querySelector(".country-selector select");
const loadError = document.querySelector(".load-error");
const loadErrorMessage = loadError.querySelector(".load-error-message");
const localServerLink = loadError.querySelector(".local-server-link");
const API_ORIGIN = window.location.hostname === "rafaelsimor.github.io"
  ? "https://babydle-image-proxy.rafaelsimor.workers.dev"
  : window.location.origin;
let activePreview = null;
const preloadedArtwork = new Map();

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

function setPlayButtonPlaying(button, isPlaying) {
  const icon = button.querySelector("span");
  icon.className = isPlaying ? "stop-icon" : "play-icon";
  button.setAttribute("aria-label", isPlaying ? "Stop preview" : "Play preview");
}

function getImageUrl(url) {
  const imageUrl = new URL("/image", API_ORIGIN);
  imageUrl.searchParams.set("url", url);
  return imageUrl.toString();
}

function preloadArtwork(url) {
  const imageUrl = getImageUrl(url);
  if (preloadedArtwork.has(imageUrl)) {
    return;
  }

  const image = new Image();
  image.src = imageUrl;
  preloadedArtwork.set(imageUrl, image);
}

function stopPreview() {
  if (!activePreview) {
    return;
  }

  activePreview.audio.pause();
  activePreview.audio.currentTime = 0;
  setPlayButtonPlaying(activePreview.button, false);
  activePreview = null;
}

async function loadMusicClues() {
  if (window.location.protocol === "file:") {
    loadErrorMessage.textContent = "Open this page through the local server to load album samples: ";
    localServerLink.hidden = false;
    loadError.hidden = false;
    return;
  }

  const response = await fetch(`${API_ORIGIN}/api/albums?country=${encodeURIComponent(countrySelector.value)}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Album request failed with status ${response.status}`);
  }

  const result = await response.json();
  const tracks = result.data;
  const gameVersion = typeof result.gameVersion === "string" && result.gameVersion.length > 0
    ? result.gameVersion
    : null;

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

  const country = countrySelector.value;
  const savedCountryState = dailyGuessState.countries[country];
  const savedGameVersion = savedCountryState?.gameVersion ?? null;
  const isValidGuess = (guess, roundIndex) =>
    guess
    && Number.isSafeInteger(guess.trackIndex)
    && guess.trackIndex >= roundIndex * 4
    && guess.trackIndex < roundIndex * 4 + 4
    && typeof guess.isCorrect === "boolean";
  const guesses = [];

  if (savedGameVersion === gameVersion && Array.isArray(savedCountryState?.guesses)) {
    for (let roundIndex = 0; roundIndex < 3; roundIndex += 1) {
      if (!isValidGuess(savedCountryState.guesses[roundIndex], roundIndex)) {
        break;
      }
      guesses.push(savedCountryState.guesses[roundIndex]);
    }
  } else if (savedGameVersion === gameVersion && isValidGuess(savedCountryState, 0)) {
    guesses.push(savedCountryState);
  }

  const rounds = roundColumns.map((column, roundIndex) => {
    const roundStart = roundIndex * 4;
    const roundTracks = tracks.slice(roundStart, roundStart + 4);
    const seedValue = gameVersion
      ? `${today}-${country}-${gameVersion}-preview-${roundIndex}`
      : roundIndex === 0
        ? `${today}-${country}-preview`
        : `${today}-${country}-preview-${roundIndex}`;
    const seededRandom = createSeededRandom(hashSeed(seedValue));
    const previewTrack = roundTracks[Math.floor(seededRandom() * roundTracks.length)];
    const answerTrackIndex = tracks.findIndex((track, index) =>
      index >= roundStart && index < roundStart + 4 && track.album.id === previewTrack.album.id
    );
    const playButton = column.querySelector(".play-link");
    const content = column.querySelector(".round-content");
    const lockIcon = column.querySelector(".lock-icon");
    const tiles = Array.from(column.querySelectorAll(".album-link"));

    playButton.addEventListener("click", async () => {
      if (activePreview?.button === playButton) {
        stopPreview();
        return;
      }
      if (activePreview) {
        stopPreview();
      }

      const audio = new Audio(`${API_ORIGIN}/api/preview?id=${encodeURIComponent(previewTrack.id)}`);
      activePreview = { audio, button: playButton };
      setPlayButtonPlaying(playButton, true);
      audio.addEventListener("ended", () => {
        if (activePreview?.audio === audio) {
          stopPreview();
        }
      });

      try {
        await audio.play();
      } catch (error) {
        if (activePreview?.audio !== audio) {
          return;
        }
        stopPreview();
        console.error("Unable to play the music preview.", error);
        loadErrorMessage.textContent = "Unable to play this track preview. Please try again.";
        loadError.hidden = false;
      }
    });

    tiles.forEach((tile, tileIndex) => {
      const trackIndex = roundStart + tileIndex;
      const track = tracks[trackIndex];
      const description = `${track.album.title} by ${track.artist.name}`;
      const image = tile.querySelector("img");
      image.src = getImageUrl(track.album.cover_medium);
      image.alt = `Album cover: ${description}`;
      tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}`);

      tile.addEventListener("click", (event) => {
        event.preventDefault();
        if (roundIndex > guesses.length) {
          return;
        }

        dialogArtwork.src = getImageUrl(track.album.cover_big);
        dialogArtwork.alt = `Selected album cover: ${track.album.title}`;
        dialogTitle.textContent = track.album.title;
        dialogDescription.textContent = track.artist.name;
        const submittedGuess = guesses[roundIndex];
        dialogAction.hidden = Boolean(submittedGuess);
        if (submittedGuess) {
          const shouldShowResult = trackIndex === submittedGuess.trackIndex;
          if (shouldShowResult) {
            showSubmittedGuess(roundIndex);
          } else {
            dialogResult.hidden = true;
            dialogAnswerHeading.hidden = true;
            dialogAnswer.hidden = true;
          }
        } else {
          dialogResult.hidden = true;
          dialogAnswerHeading.hidden = true;
          dialogAnswer.hidden = true;
        }

        dialogAction.onclick = () => {
          if (guesses[roundIndex]) {
            return;
          }

          guesses[roundIndex] = {
            trackIndex,
            isCorrect: track.album.id === previewTrack.album.id
          };
          dailyGuessState.countries[country] = { gameVersion, guesses };
          try {
            window.localStorage.setItem("babydle-guesses", JSON.stringify(dailyGuessState));
          } catch (error) {
            reportGuessStorageError(error);
          }
          renderRoundState();
          showSubmittedGuess(roundIndex);
        };
        clueDialog.showModal();
      });
    });

    return { answerTrackIndex, column, content, lockIcon, playButton, previewTrack, tiles, roundStart };
  });

  function showSubmittedGuess(roundIndex) {
    const guess = guesses[roundIndex];
    const { previewTrack } = rounds[roundIndex];
    const answerImage = dialogAnswer.querySelector("img");
    answerImage.src = getImageUrl(previewTrack.album.cover_medium);
    answerImage.alt = `Correct album cover: ${previewTrack.album.title}`;
    dialogAnswer.querySelector(".dialog-answer-song").textContent = previewTrack.title;
    dialogAnswer.querySelector(".dialog-answer-artist").textContent = previewTrack.artist.name;
    dialogAnswer.querySelector(".dialog-answer-album").textContent = previewTrack.album.title;
    dialogResult.textContent = guess.isCorrect ? "Hit!" : "Miss!";
    dialogAnswerHeading.textContent = guess.isCorrect ? "You're right, it's:" : "You're wrong, it's:";
    dialogResult.classList.toggle("is-correct", guess.isCorrect);
    dialogAction.hidden = true;
    dialogResult.hidden = false;
    dialogAnswerHeading.hidden = false;
    dialogAnswer.hidden = false;
  }

  function renderRoundState() {
    rounds.forEach((round, roundIndex) => {
      const unlocked = roundIndex <= guesses.length;
      const guess = guesses[roundIndex];

      round.column.classList.toggle("active-column", unlocked);
      round.column.classList.toggle("locked-column", !unlocked);
      round.content.hidden = !unlocked;
      if (unlocked && round.lockIcon) {
        round.lockIcon.remove();
        round.lockIcon = null;
      }
      const hasValidPreview = Number.isSafeInteger(round.previewTrack.id) && round.previewTrack.id > 0;
      round.playButton.disabled = !unlocked || !hasValidPreview;
      if (unlocked && !hasValidPreview && !round.previewErrorReported) {
        console.error(`The selected track preview for round ${roundIndex + 1} is unavailable.`);
        loadErrorMessage.textContent = `The round ${roundIndex + 1} track preview is unavailable.`;
        loadError.hidden = false;
        round.previewErrorReported = true;
      }

      round.tiles.forEach((tile, tileIndex) => {
        const trackIndex = round.roundStart + tileIndex;
        const track = tracks[trackIndex];
        const description = `${track.album.title} by ${track.artist.name}`;
        const selected = guess && guess.trackIndex === trackIndex;
        const isAnswer = trackIndex === round.answerTrackIndex;

        tile.classList.toggle("has-submitted-guess", Boolean(guess));
        tile.classList.toggle("is-answer", Boolean(guess && isAnswer));
        tile.classList.toggle("is-correct", Boolean(selected && guess.isCorrect));
        tile.classList.toggle("is-incorrect", Boolean(selected && !guess.isCorrect));

        if (selected) {
          const result = guess.isCorrect ? "correct" : "incorrect";
          tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}; ${result} guess`);
        } else if (guess && isAnswer) {
          tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}; correct answer`);
        } else {
          tile.setAttribute("aria-label", `Guess this album for the loaded song: ${description}`);
        }
      });
    });

    const activeRound = rounds[guesses.length];
    if (activeRound) {
      activeRound.tiles.forEach((_, tileIndex) => {
        const track = tracks[activeRound.roundStart + tileIndex];
        preloadArtwork(track.album.cover_big);
      });
    }
  }

  renderRoundState();
}

loadMusicClues().catch((error) => {
  console.error("Unable to load music clues.", error);
  loadErrorMessage.textContent = "Unable to load the music clues. Please check the local server and reload the page.";
  loadError.hidden = false;
});

clueDialog.querySelector(".dialog-close").addEventListener("click", () => clueDialog.close());

clueDialog.addEventListener("close", () => {
  if (clueDialog.open) {
    return;
  }

  dialogArtwork.removeAttribute("src");
  dialogArtwork.alt = "";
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
