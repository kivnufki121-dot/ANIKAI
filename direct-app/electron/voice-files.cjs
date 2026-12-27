"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const playable = /\.(mp4|webm|ogv|m4v|mov|mkv)$/i;
const otherVideo = /\.(avi|wmv|mpg|mpeg|flv|ts|m2ts|3gp)$/i;

// Only a native directory picker supplies root. The renderer never receives
// directory names, paths, rejected filenames or a reusable folder capability.
async function readSeason(root) {
  const resolved = await fs.realpath(root);
  if (resolved === path.parse(resolved).root)
    throw Error("Выберите отдельную папку одного сезона.");
  let entries = 0,
    unsupported = 0,
    unreadable = 0;
  const files = [];
  const top = path.basename(resolved);
  async function visit(dir, depth) {
    const list = await fs.opendir(dir);
    for await (const item of list) {
      if (++entries > 6000)
        throw Error(
          "Слишком много файлов. Выберите отдельную папку одного сезона.",
        );
      if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
      const source = path.join(dir, item.name);
      if (item.isDirectory() && depth === 0) {
        try {
          if ((await fs.realpath(source)) === source) await visit(source, 1);
        } catch (e) {
          if (!e.code) throw e;
          unreadable++;
        }
        continue;
      }
      if (!item.isFile()) continue;
      if (!playable.test(item.name)) {
        if (otherVideo.test(item.name)) unsupported++;
        continue;
      }
      try {
        const info = await fs.lstat(source);
        if (
          !info.isFile() ||
          !info.size ||
          (await fs.realpath(source)) !== source
        ) {
          unreadable++;
          continue;
        }
      } catch {
        unreadable++;
        continue;
      }
      if (files.length >= 1200)
        throw Error("Выберите не более 1200 видео одного сезона.");
      files.push({
        path: source,
        name: item.name,
        group: depth === 0 ? top : top + " " + path.basename(dir),
      });
    }
  }
  await visit(resolved, 0);
  files.sort((a, b) =>
    a.path.localeCompare(b.path, "ru", { numeric: true, sensitivity: "base" }),
  );
  return { files, unsupported, unreadable };
}

// All three pickers must return the same local URL for the same path.
function registerLocalVideos(paths, current) {
  const known = new Map(Object.entries(current).map(([id, f]) => [f, id]));
  let media = current;
  const files = paths.map((file) => {
    let id = known.get(file);
    if (!id) {
      id = randomUUID();
      known.set(file, id);
      if (media === current) media = { ...current };
      media[id] = file;
    }
    return {
      id,
      name: path.basename(file),
      url: "anikai-media://" + id + "/video",
    };
  });
  return { media, files };
}

function registerVoiceFiles(scan, options, matchVoiceFiles, current) {
  const { matched, skipped } = matchVoiceFiles(scan.files, {
    folder: true,
    total: options?.total,
    movie: options?.movie === true,
  });
  const { media, files } = registerLocalVideos(
    matched.map(({ index }) => scan.files[index].path),
    current,
  );
  return {
    media,
    result: {
      files: matched.map(({ number, studio }, i) => ({
        name: files[i].name,
        number,
        studio,
        url: files[i].url,
      })),
      skipped: {
        ...skipped,
        unsupported: scan.unsupported,
        unreadable: scan.unreadable,
      },
    },
  };
}
module.exports = { readSeason, registerLocalVideos, registerVoiceFiles };
