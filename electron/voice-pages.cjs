"use strict";
// Only studio-specific, numeric release slugs may leave the application.
function voiceURL(site, path) {
  const base =
    site === "AniDub"
      ? "https://anidub.com/"
      : site === "AniStar"
        ? "https://anistar.org/"
        : null;
  if (
    !base ||
    typeof path !== "string" ||
    !/^[1-9]\d{0,7}-[a-z0-9_-]{1,260}\.html$/i.test(path)
  )
    throw Error("Неверная страница студии");
  return base + path;
}
module.exports = { voiceURL };
