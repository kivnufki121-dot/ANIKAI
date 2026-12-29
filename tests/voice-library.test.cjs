const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {
  readSeason,
  registerLocalVideos,
  registerVoiceFiles,
} = require("../electron/voice-files.cjs");
const { roomMedia } = require("../electron/room-media.cjs");
const matcher = import("../src/voice-match.mjs");
const labels = import("../src/voices.mjs");

test("folder, filename and embedded studio spellings agree with the room allow-list", async () => {
  const { voiceStudio } = await labels;
  const names = ["AniLiberty", "AnimeVost", "AniRise", "AniDZR", "AniMaunt"];
  const cases = ["АниЛиберти", "Аниме.Вост", "Ani_Rise", "ани-дзр", "АниМаунт"];
  assert.deepEqual(
    cases.map((name) => voiceStudio("S02E01 [" + name + "].mkv")),
    names,
  );
  assert.deepEqual(
    roomMedia(
      { media: 18, track: 0, tracks: [...names, "private/recording"] },
      true,
    ).tracks,
    [...names, "Дорожка 6"],
  );
  assert.equal(voiceStudio("AniLiberty + Studio Band"), "");
  assert.equal(voiceStudio("AnimeVoster"), "");
});

test("marked, bracketed, Russian and plain episode numbers ignore quality and season markers", async () => {
  const { matchVoiceFiles } = await matcher;
  const names = [
    "S01E01.webm",
    "S01-E02.mp4",
    "1x03.mp4",
    "Title - 04 [1080p x264].mp4",
    "05. Название.avi",
    "[06] [1080p].mkv",
    "7 серия [HEVC].mkv",
    "Серия 08.m4v",
    "EP.09.mkv",
    "Season 1 - 10.mp4",
    "11.AniDub.mp4",
    "[AniDub] 12 [720p].mkv",
  ];
  const result = matchVoiceFiles(
    names.map((name) => ({ name, group: "Сезон 1 AniDub" })),
    { folder: true, total: 12 },
  );
  assert.deepEqual(
    result.matched.map((x) => [names[x.index], x.number, x.studio]),
    names.map((n, i) => [n, i + 1, "AniDub"]),
  );
});

test("expanded studio labels import by episode while mixed labels stay unresolved", async () => {
  const { matchVoiceFiles } = await matcher;
  const aliases = [
    "Sovet.Romantica",
    "JAM-Club",
    "Amazing_Dubbing",
    "Ani Baza",
    "Onibaku Group",
    "Fumo-Dub",
  ];
  const result = matchVoiceFiles(
    aliases.map((studio, index) => ({
      name: `S01E0${index + 1} [${studio}].mkv`,
    })),
    { total: 6 },
  );
  assert.deepEqual(
    result.matched.map(({ number, studio }) => [number, studio]),
    [
      [1, "SovetRomantica"],
      [2, "JAM Club"],
      [3, "Amazing Dubbing"],
      [4, "AniBaza"],
      [5, "Onibaku"],
      [6, "FumoDub"],
    ],
  );
  const ambiguous = matchVoiceFiles(
    [{ name: "S01E01 [AniBaza + FumoDub].mkv" }],
    { total: 1 },
  );
  assert.deepEqual(ambiguous.matched, []);
  assert.equal(ambiguous.skipped.unknown, 1);
});

test("dotted video tags after an episode are not fractional episode numbers", async () => {
  const { matchVoiceFiles } = await matcher;
  const files = [
    "Title.S01E03.1080p.WEB-DL.AniDub.mkv",
    "1x04.720P.x264 [AniDub].mp4",
    "Серия 05.1920x1080 [AniDub].mkv",
    "EP06.10bit.2160p.AniDub.webm",
  ].map((name) => ({ name }));
  for (const folder of [true, false]) {
    const result = matchVoiceFiles(files, { folder, total: 5, episode: 1 });
    assert.deepEqual(
      result.matched.map((row) => row.number),
      [3, 4, 5],
    );
    assert.deepEqual(result.skipped, { unknown: 0, number: 0, range: 1 });
  }
});

test("combined and fractional episodes never fall back to the current episode", async () => {
  const { matchVoiceFiles } = await matcher;
  for (const name of [
    "S01E07E08.mkv",
    "S01E03+04_720p.mkv",
    "S01E03-04.1080p.mkv",
    "S01E03.5.1080p.mkv",
    "Серия 03,5.mkv",
    "S01E03.1080preview.mkv",
  ]) {
    const file = { name: "[AniDub] " + name };
    for (const folder of [true, false]) {
      const result = matchVoiceFiles([file], { folder, episode: 2 });
      assert.deepEqual(result.matched, [], name);
      assert.equal(result.skipped.number, 1, name);
    }
  }
});

test("extras, unmarked numbers, quality, ranges and duplicate studios are not guessed", async () => {
  const { matchVoiceFiles } = await matcher;
  const names = [
    "720.mp4",
    "[1080p].mp4",
    "Трейлер 2.mp4",
    "S01E03-E04.mkv",
    "Title 01-02.mkv",
    "E05 E06.mp4",
    "EP0.webm",
    "2024.mp4",
    "creditless OP 1.webm",
    "Title 5.1.mp4",
    "01 [AniStar].mp4",
    "Title.webm",
    "S01E21.mp4",
    "S01E02.5.mp4",
  ];
  const result = matchVoiceFiles(
    names.map((name) => ({ name, group: "AnimeVost" })),
    { folder: true, total: 20 },
  );
  assert.deepEqual(result.matched, []);
  assert.equal(result.skipped.unknown, 1);
  assert.equal(result.skipped.range, 1);
  assert.equal(result.skipped.number, names.length - 2);
  const example = [{ name: "Film [Studio Band].mkv" }];
  assert.equal(matchVoiceFiles(example, { episode: 5 }).matched[0].number, 5);
  assert.equal(
    matchVoiceFiles(example, { episode: 5, folder: true }).matched.length,
    0,
  );
  assert.equal(
    matchVoiceFiles(example, { movie: true, folder: true }).matched[0].number,
    1,
  );
  assert.equal(
    matchVoiceFiles([...example, ...example], { movie: true, folder: true })
      .matched.length,
    0,
  );
});

test("mixed seasons are rejected as a unit without any media registration", async () => {
  const { matchVoiceFiles } = await matcher;
  for (const files of [
    [
      { group: "S01 AniDub", name: "01.mp4" },
      { group: "S02 AniDub", name: "02.mp4" },
    ],
    [{ group: "Сезон 2", name: "S01E01 [AniDub].mkv" }],
    [{ group: "2 сезон", name: "1x03 [AniDub].mkv" }],
  ])
    assert.throws(
      () => matchVoiceFiles(files, { folder: true }),
      /одного сезона/,
    );
});

test("Russian season labels with ordinal suffixes and number signs are detected before import", async () => {
  const { matchVoiceFiles } = await matcher;
  assert.throws(
    () =>
      matchVoiceFiles(
        [
          { group: "2-й сезон AniDub", name: "01.mkv" },
          { group: "Сезон № 3 AniDub", name: "02.mkv" },
        ],
        { folder: true },
      ),
    /одного сезона/,
  );
  const result = matchVoiceFiles(
    [
      { group: "2-й сезон AniDub", name: "01.mkv" },
      { group: "2-й сезон AniDub", name: "02.mkv" },
    ],
    { folder: true, total: 2 },
  );
  assert.deepEqual(result.matched.map((row) => row.number), [1, 2]);
});

test("single, multiple and folder selections share IDs by full path without mutating saved media", async () => {
  const { matchVoiceFiles } = await matcher;
  const a = path.join("AniDub", "01.mkv");
  const b = path.join("AnimeVost", "01.mkv");
  const initial = Object.freeze({});
  const single = registerLocalVideos([a], initial);
  const batch = registerLocalVideos([b, a, b], Object.freeze(single.media));
  assert.deepEqual(batch.files[1], single.files[0]);
  assert.deepEqual(batch.files[0], batch.files[2]);
  assert.notEqual(batch.files[0].url, batch.files[1].url);
  assert.equal(Object.keys(batch.media).length, 2);

  const scan = {
    files: [a, b].map((file) => ({
      path: file, name: path.basename(file), group: path.dirname(file),
    })),
    unsupported: 0,
    unreadable: 0,
  };
  const folder = registerVoiceFiles(scan, {}, matchVoiceFiles, batch.media);
  assert.equal(folder.media, batch.media);
  assert.deepEqual(
    folder.result.files.map((file) => file.url),
    [single.files[0].url, batch.files[0].url],
  );
  assert.equal(registerLocalVideos([b], folder.media).media, batch.media);
});

test("a chosen season stays within one directory level and only matched files get stable local URLs", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "anikai-voice-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const root = path.join(dir, "Конфиденциальная папка");
  const write = async (f, s = "fixture") => {
    const file = path.join(root, f);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, s);
  };
  await write("AniDub/01.mp4");
  await write("AniDub/02.mkv");
  await write("AniDub/Другие серии/03.mp4");
  await write("AniDub/.04.webm");
  await write("AnimeVost/02.webm");
  await write("AniDub/03.avi");
  await write("AniDub/04.mp4", "");
  await write("AniDub/05.mp4");
  await write("readme.txt");
  await write("00.mp4");
  await write("series-01.txt");
  await write("../Гостевой файл/01.mp4");
  if (process.platform !== "win32") {
    await fs.symlink(
      path.join(dir, "Гостевой файл"),
      path.join(root, "AniStar"),
    );
    await fs.symlink(
      path.join(dir, "Гостевой файл", "01.mp4"),
      path.join(root, "AniDub", "03.mp4"),
    );
  }
  await assert.rejects(readSeason(path.parse(dir).root), /одного сезона/);
  const scan = await readSeason(root);
  const { matchVoiceFiles } = await matcher;
  const original = {};
  const first = registerVoiceFiles(
    scan,
    { total: 3 },
    matchVoiceFiles,
    original,
  );
  assert.equal(first.result.files.length, 3);
  assert.deepEqual(first.result.skipped, {
    unknown: 1,
    number: 0,
    range: 1,
    unsupported: 1,
    unreadable: 1,
  });
  assert.deepEqual(original, {});
  assert.equal(Object.keys(first.media).length, 3);
  assert.ok(!JSON.stringify(first.result).includes("Конфиденциальная"));
  assert.ok(!JSON.stringify(first.result).includes("Гостевой"));
  for (const f of first.result.files)
    assert.match(f.url, /^anikai-media:\/\/[0-9a-f-]{36}\/video$/);
  const again = registerVoiceFiles(
    scan,
    { total: 3 },
    matchVoiceFiles,
    first.media,
  );
  assert.deepEqual(again, first);
});

test("both the standalone build and Windows installer include the MKV sample and native track integration", async () => {
  const base = path.join(__dirname, "..", "direct-app");
  assert.deepEqual(
    await fs.readFile(path.join(base, "dist", "audio-test.mkv")),
    await fs.readFile(path.join(__dirname, "..", "public", "audio-test.mkv")),
  );
  const { staticHandler } = require("../electron/static.cjs");
  const sample = await staticHandler(path.join(base, "dist"))(
    new Request("anikai-app://app/audio-test.mkv"),
  );
  assert.equal(sample.status, 200);
  assert.equal(sample.headers.get("content-type"), "video/x-matroska");
  const { matchVoiceFiles } =
    await import("../direct-app/dist/voice-match.mjs");
  assert.equal(
    matchVoiceFiles([{ name: "Episode 4.mkv", group: "AniDub" }], {
      folder: true,
    }).matched[0].number,
    4,
  );
  assert.match(
    await fs.readFile(path.join(base, "electron/main.cjs"), "utf8"),
    /enableBlinkFeatures:\s*"AudioVideoTracks"/,
  );
});
