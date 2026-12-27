// Entry script for "/admin/": remove any spot from the public map. Not linked from other pages.
// The key stays in memory only. The server checks it here and again for every deletion.

import { adminDeleteSpot, checkAdminKey, getMap } from "../api.js";
import { mountShell } from "../components/shell.js";
import { NOT_CONFIRMED_BY_AI } from "../lib/dom.js";

mountShell("admin");
const formEl = document.getElementById("admin-form");
const keyEl = document.getElementById("admin-key");
const statusEl = document.getElementById("admin-status");
const listEl = document.getElementById("admin-list");
let acceptedKey = "";

function createCard(spot) {
  const card = document.createElement("article");
  card.className = "public-spot-card";

  const media = document.createElement("div");
  media.className = "public-spot-media";
  if (spot.crop) {
    const image = document.createElement("img");
    image.src = spot.crop;
    image.alt = "Photo of the reported spot";
    media.appendChild(image);
  } else {
    const note = document.createElement("div");
    note.className = "public-spot-media-empty";
    note.textContent = NOT_CONFIRMED_BY_AI;
    media.appendChild(note);
  }

  const body = document.createElement("div");
  body.className = "public-spot-body";
  const road = document.createElement("h2");
  road.className = "card-title";
  road.textContent = spot.road_name || "Unnamed road";
  const place = document.createElement("a");
  const coordinates = `${spot.lat.toFixed(5)},${spot.lon.toFixed(5)}`;
  place.href = `https://maps.google.com/?q=${coordinates}`;
  place.target = "_blank";
  place.rel = "noopener noreferrer";
  place.textContent = coordinates;
  const info = document.createElement("p");
  info.className = "helper-text";
  info.textContent = `${spot.severity} · ${spot.authority_name || "Unknown authority"}`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-danger btn-sm";
  button.textContent = "Remove Spot";
  button.addEventListener("click", async () => {
    if (!window.confirm(`Remove the spot on ${road.textContent} and its photo for good?`)) return;
    button.disabled = true;
    try {
      await adminDeleteSpot(spot.id, acceptedKey);
      await showSpots("Spot removed. ");
    } catch (error) {
      statusEl.textContent = `Could not remove the spot: ${error.message}`;
      button.disabled = false;
    }
  });

  body.append(road, info, place, button);
  card.append(media, body);
  return card;
}

async function showSpots(message = "") {
  const spots = await getMap();
  listEl.replaceChildren(...spots.map(createCard));
  statusEl.textContent = `${message}${spots.length} public spot${spots.length === 1 ? "" : "s"}.`;
}

formEl.addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = keyEl.value.trim();
  listEl.replaceChildren();
  statusEl.textContent = "Checking the key…";
  try {
    await checkAdminKey(key);
    acceptedKey = key;
    await showSpots();
  } catch (error) {
    statusEl.textContent = `Could not open the list: ${error.message}`;
  }
});
