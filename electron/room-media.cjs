"use strict";

// No URLs, filenames, arbitrary metadata or player configuration in guest data.
const studios = new Set([
  "AniDub",
  "AniStar",
  "StudioBand",
  "AniLibria",
  "AniMedia",
  "AniFilm",
  "SHIZA Project",
  "Dream Cast",
  "Reanimedia",
  "Flarrow Films",
  "Crunchyroll",
  "AniLiberty",
  "AnimeVost",
  "AniRise",
  "AniDZR",
  "AniMaunt",
  "SovetRomantica",
  "JAM Club",
  "Amazing Dubbing",
  "AniBaza",
  "Onibaku",
  "FumoDub",
]);
const reactions = new Set(["👍", "❤️", "😂", "👏", "😮"]);
function roomReaction(emoji) {
  return typeof emoji === "string" && reactions.has(emoji) ? emoji : null;
}
function roomMedia(data, live = false) {
  const media =
    Number.isSafeInteger(data?.media) && data.media > 0 ? data.media : 0;
  const seconds = data?.duration;
  const duration =
    media && Number.isFinite(seconds) && seconds > 0 && seconds <= 86400
      ? seconds
      : 0;
  const view = { media, duration };
  if (
    live &&
    media &&
    Array.isArray(data.tracks) &&
    data.tracks.length >= 2 &&
    data.tracks.length <= 32 &&
    Number.isInteger(data.track) &&
    data.track >= 0 &&
    data.track < data.tracks.length
  ) {
    view.tracks = data.tracks.map((name, i) =>
      studios.has(name) ? name : "Дорожка " + (i + 1),
    );
    view.track = data.track;
  }
  return view;
}
function mediaCommand(msg, view, control, voices = false) {
  if (!view?.media || msg.media !== view.media) return null;
  if (
    msg.cmd === "seek" &&
    control &&
    view.duration > 0 &&
    Number.isFinite(msg.time) &&
    msg.time >= 0 &&
    msg.time <= view.duration
  )
    return { cmd: "seek", media: view.media, time: msg.time };
  if (
    msg.cmd === "voice" &&
    voices &&
    Number.isInteger(msg.track) &&
    msg.track >= 0 &&
    msg.track < view.tracks?.length
  )
    return { cmd: "voice", media: view.media, track: msg.track };
  return null;
}
// The server and viewer use different clocks. Send the age, never a wall-clock timestamp.
function elapsed(stamp, now) {
  return Number.isFinite(stamp) ? Math.min(1500, Math.max(0, now - stamp)) : 0;
}
module.exports = { roomMedia, mediaCommand, elapsed, roomReaction };
