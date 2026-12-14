// Category keys are provider-independent; IDs are resolved from each API's own reference list.
const categories = Object.freeze({
  action: ["Экшен", "Action", "Боевик"],
  adventure: ["Приключения", "Adventure"],
  comedy: ["Комедия", "Comedy"],
  romance: ["Романтика", "Romance"],
  drama: ["Драма", "Drama"],
  fantasy: ["Фэнтези", "Fantasy", "Фентези"],
  scifi: ["Фантастика", "Sci-Fi", "Science Fiction", "Научная фантастика"],
  mystery: ["Детектив", "Mystery"],
  horror: ["Ужасы", "Horror"],
  thriller: ["Триллер", "Thriller"],
  school: ["Школа", "School"],
  slice: ["Повседневность", "Slice of Life"],
  sports: ["Спорт", "Sports"],
  isekai: ["Исекай", "Isekai", "Попаданцы"],
  supernatural: ["Сверхъестественное", "Supernatural"],
  mecha: ["Меха", "Mecha"],
  historical: ["Исторический", "Historical", "История"],
  psychological: ["Психологическое", "Psychological", "Психология"],
  music: ["Музыка", "Music"],
  martial: ["Боевые искусства", "Martial Arts"],
  mystic: ["Мистика", "Mysticism"],
  samurai: ["Самураи", "Samurai"],
  magic: ["Магия", "Magic"],
  demons: ["Демоны", "Demons"],
  vampires: ["Вампиры", "Vampire", "Vampires"],
  cyberpunk: ["Киберпанк", "Cyberpunk"],
  postapocalyptic: ["Постапокалипсис", "Post-Apocalyptic"],
  military: ["Военное", "Военная тематика", "Military"],
  shounen: ["Сёнэн", "Сёнен", "Shounen", "Shonen"],
  seinen: ["Сэйнэн", "Seinen"],
  shoujo: ["Сёдзё", "Shoujo", "Shojo"],
  josei: ["Дзёсэй", "Josei"],
  chinese: ["Китайская анимация", "Chinese Animation", "Дунхуа"],
});
function valid(key) {
  return typeof key === "string" && Object.hasOwn(categories, key);
}
const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е");
function resolveGenre(key, list, provider) {
  if (!valid(key) || !Array.isArray(list))
    throw Error("Справочник жанров недоступен");
  const names = categories[key].map(norm);
  for (const alias of names) {
    const ids = [
      ...new Set(
        list
          .filter(
            (g) =>
              g &&
              Number.isSafeInteger(g.id) &&
              g.id > 0 &&
              (provider !== "shiki" ||
                !g.entry_type ||
                String(g.entry_type).toLowerCase() === "anime") &&
              [g.russian, g.name, g.title].some((n) => norm(n) === alias),
          )
          .map((g) => g.id),
      ),
    ];
    if (ids.length === 1) return ids[0];
    if (ids.length > 1) throw Error("Неоднозначный жанр");
  }
  throw Error("Жанр не представлен в каталоге");
}
// Canonical keys protect IPC/cache against malformed values and make order irrelevant.
function keys(value) {
  const a = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [];
  return [...new Set(a.filter(valid))].sort();
}
function selection(q = {}) {
  const exclude = keys(q.excludeGenreKeys);
  const include = keys(q.genreKeys ?? q.genreKey).filter(
    (k) => !exclude.includes(k),
  );
  return { include, exclude };
}
function resolveSelection(q, list, provider) {
  const { include, exclude } = selection(q);
  const positive = [
    ...new Set(include.map((k) => resolveGenre(k, list, provider))),
  ];
  const negative = [
    ...new Set(exclude.map((k) => resolveGenre(k, list, provider))),
  ];
  if (positive.some((id) => negative.includes(id)))
    throw Error("Противоречивые фильтры жанров");
  return { positive, negative };
}
function excludeFromPage(items, negative) {
  if (!negative.length) return items;
  return items.filter(
    (item) =>
      Array.isArray(item?.genres) &&
      item.genres.every((g) => Number.isSafeInteger(g?.id)) &&
      !item.genres.some((g) => negative.includes(g.id)),
  );
}
module.exports = {
  categories,
  valid,
  resolveGenre,
  selection,
  resolveSelection,
  excludeFromPage,
};
