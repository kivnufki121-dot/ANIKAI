const test = require("node:test");
const assert = require("node:assert/strict");
const { voiceURL } = require("../electron/voice-pages.cjs");
const voices = import("../src/voices.mjs");
test("studio names accept Unicode aliases and reject ambiguous labels", async () => {
  const { voiceStudio, audioTitle } = await voices;
  for (const [text, expected] of [
    ["Ани-Даб [720p]", "AniDub"],
    ["S01E01.AniStar.mkv", "AniStar"],
    ["Студийная Банда", "StudioBand"],
    ["Studio_Band ru", "StudioBand"],
    ["AniDub + AniStar", ""],
    ["Anidubbers", ""],
    ["Russian", ""],
  ]) {
    assert.equal(voiceStudio(text), expected);
  }
  assert.equal(
    audioTitle({ labels: [{ text: "StudioBand" }], lang: "ru" }, 0),
    "StudioBand · ru",
  );
  assert.equal(audioTitle({}, 1), "Дорожка 2");
});
test("favorite voice wins over an old position and returns after a missing episode", async () => {
  const { favoriteVoiceSource } = await voices;
  const aniStar = { id: "star-1", studio: "AniStar", name: "AniStar · 1" };
  const old = { id: "old-1", studio: "AniDub", name: "AniDub · 1" };
  assert.equal(
    favoriteVoiceSource([old, aniStar], {
      favorite: "Ани-Стар",
      rememberedId: old.id,
      hasPosition: (source) => source.id === old.id,
    }).id,
    aniStar.id,
  );
  const fallback = { id: "fallback", studio: "AniDub", name: "AniDub · 2" };
  assert.equal(
    favoriteVoiceSource([fallback], { favorite: "AniStar" }).id,
    fallback.id,
  );
  const returned = { id: "star-3", studio: "AniStar", name: "AniStar · 3" };
  assert.equal(
    favoriteVoiceSource([fallback, returned], { favorite: "AniStar" }).id,
    returned.id,
  );
});
test("studio links require the correct season and an in-range episode", async () => {
  const { knownVoicePages, voicePages } = await voices;
  assert.deepEqual(
    knownVoicePages(40748, 2020, 24).map((x) => x.site),
    ["AniDub", "AniStar"],
  );
  for (const args of [
    [40748, 2021, 1],
    [40748, 2020, 25],
    [40748, 2020, 0],
    [40748, 2020, 1.5],
    ["libria-40748", 2020, 1],
    [32281, 2016, 2],
  ])
    assert.deepEqual(knownVoicePages(...args), []);
  for (const [id, entry] of Object.entries(voicePages))
    for (const { site, path } of knownVoicePages(Number(id), entry.year)) {
      assert.equal(
        new URL(voiceURL(site, path)).hostname,
        site === "AniDub" ? "anidub.com" : "anistar.org",
      );
    }
});
test("only fixed origins and numeric release pages may open externally", () => {
  for (const bad of [
    "https://example.org",
    "1-watch.html?ref=2",
    "01-foo.html",
    "1-../watch.html",
    "1-foo%2fother.html",
    "1-a.html#x",
    "sitemap.xml",
    null,
  ])
    assert.throws(() => voiceURL("AniDub", bad));
  assert.throws(() => voiceURL("unknown", "1-watch.html"));
});

test("additional studio aliases are recognized in local filenames and shared without filenames", async () => {
  const { voiceStudio } = await voices;
  const { roomMedia } = require("../electron/room-media.cjs");
  const names = [
    "AniLibria",
    "AniMedia",
    "AniFilm",
    "SHIZA Project",
    "Dream Cast",
    "Reanimedia",
    "Flarrow Films",
    "Crunchyroll",
  ];
  const aliases = [
    "АниЛибрия",
    "Ani.Media",
    "Ани-Фильм",
    "Shiza_Project",
    "DreamCast",
    "Реанимедиа",
    "Flarrow-Films",
    "Crunchyroll",
  ];
  const tracks = aliases.map((x) => voiceStudio("Serie 04 [" + x + "].mkv"));
  assert.deepEqual(tracks, names);
  assert.deepEqual(
    roomMedia({ media: 102, tracks, track: 2 }, true).tracks,
    names,
  );
  assert.equal(voiceStudio("AniFilm + DreamCast"), "");
  assert.equal(voiceStudio("AniFilmography"), "");
});

test("new studio aliases require complete unambiguous labels and remain safe for rooms", async () => {
  const { voiceStudio } = await voices;
  const { roomMedia } = require("../electron/room-media.cjs");
  const aliases = [
    "Совет-Романтика",
    "JAM_Club",
    "Amazing.Dubbing",
    "Ани База",
    "ONIBAKU GROUP",
    "Фумо-Даб",
  ];
  const names = [
    "SovetRomantica",
    "JAM Club",
    "Amazing Dubbing",
    "AniBaza",
    "Onibaku",
    "FumoDub",
  ];
  const tracks = aliases.map((alias) =>
    voiceStudio("S01E03 [" + alias + "].mkv"),
  );
  assert.deepEqual(tracks, names);
  assert.deepEqual(
    roomMedia({ media: 103, tracks, track: 4 }, true).tracks,
    names,
  );
  for (const ambiguous of [
    "AniBaza + FumoDub",
    "JAM Session",
    "Romantica",
    "Amazing",
    "Onibakushi",
  ])
    assert.equal(voiceStudio(ambiguous), "", ambiguous);
});
