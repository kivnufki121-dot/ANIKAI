// Discovery never downloads or starts an executable.
function parseVersion(s){const m=/^v?(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})(?:-(beta|rc)\.(0|[1-9]\d{0,7}))?$/.exec(String(s));return m?[Number(m[1]),Number(m[2]),Number(m[3]),m[4]==='beta'?0:m[4]==='rc'?1:2,Number(m[5]||0)]:null}
function compare(a,b){const x=parseVersion(a),y=parseVersion(b);if(!x||!y)throw Error('INVALID_VERSION');for(let i=0;i<x.length;i++){if(x[i]>y[i])return 1;if(x[i]<y[i])return -1}return 0}
function repository(s){if(typeof s!=='string'||!/^([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})$/.test(s)||s.split('/')[1]==='.'||s.split('/')[1]==='..')throw Error('INVALID_REPOSITORY');return s}
const official = "kivnufki121-dot/ANIKAI";
function selectRelease(rows, current, repo) {
  if (!Array.isArray(rows) || !parseVersion(current)) throw Error("INVALID_RELEASE_RESPONSE");
  const allowBeta = parseVersion(current)[3] < 2;
  let best = null;
  for (const r of rows.slice(0, 100)) {
    const v = r?.tag_name;
    if (r?.draft || typeof v !== "string" || !parseVersion(v) ||
        (!allowBeta && (r.prerelease || parseVersion(v)[3] < 2)) ||
        compare(v, current) <= 0) continue;
    if (!best || compare(v, best.version) > 0)
      best = { version: v, url: "https://github.com/" + repo + "/releases/tag/" + encodeURIComponent(v) };
  }
  return best;
}

function installation({ folder, portableFile, executable }) {
  if (folder) return "folder";
  if (portableFile) return "portable";
  return /^anikai\.exe$/i.test(executable) ? "setup" : "offline";
}
function packageName(tag, kind) {
  if (!parseVersion(tag) || !/^v\d/.test(tag)) throw Error("INVALID_TAG");
  const version = tag.slice(1);
  if (kind === "portable") return "ANIKAI-Portable-" + version + ".exe";
  if (kind === "setup") return "ANIKAI-Setup-" + version + ".exe";
  return "ANIKAI-" + version + "-Offline-Setup-x64.exe";
}
async function fetchAsset(fetcher, url, signal, method = "GET") {
  for (let i = 0; i < 4; i++) {
    const r = await fetcher(url, { method, signal, redirect: "manual" });
    if (r.status === 200 && (method === "HEAD" || r.body)) return r;
    await r.body?.cancel();
    const location = r.headers.get("location");
    if (!location || ![301, 302, 303, 307, 308].includes(r.status)) break;
    const target = new URL(location, url);
    if (target.protocol !== "https:" || target.username || target.password || target.port ||
        !["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(target.hostname))
      break;
    url = target.href;
  }
  throw Error("DOWNLOAD_FAILED");
}

function manifestName(kind) {
  return kind === "portable" || kind === "setup" ? "SHA256-Extras.txt" : "SHA256SUMS.txt";
}

// The public stable channel also works without quota on the REST API.
async function latestStable(current, kind, fetcher) {
  const base = "https://github.com/" + official + "/releases";
  const signal = AbortSignal.timeout(20000);
  const response = await fetcher(base + "/latest", { method: "HEAD", redirect: "manual", signal });
  const url = response.headers.get("location");
  const tag = url?.slice((base + "/tag/").length);
  if (response.status !== 302 || !url?.startsWith(base + "/tag/v") ||
      parseVersion(tag)?.[3] !== 2) throw Error("UPDATE_UNAVAILABLE");
  if (compare(tag, current) <= 0) return null;
  const release = { version: tag, url, file: null };
  const prefix = base + "/download/" + tag + "/";
  const name = packageName(tag, kind);
  try {
    const manifest = await fetchAsset(fetcher, prefix + manifestName(kind), signal);
    let text = "";
    for await (const chunk of manifest.body) {
      if (text.length + chunk.length > 16384) return release;
      text += Buffer.from(chunk).toString("latin1");
    }
    const matches = text.split(/\r?\n/).map(line => /^([0-9a-f]{64}) [ *](.+)$/i.exec(line))
      .filter(m => m?.[2] === name);
    if (matches.length !== 1) return release;
    const head = await fetchAsset(fetcher, prefix + name, signal, "HEAD");
    const size = Number(head.headers.get("content-length"));
    if (Number.isSafeInteger(size) && size > 0 && size <= 1024 ** 3)
      release.file = { name, url: prefix + name, size, kind, sha256: matches[0][1].toLowerCase() };
  } catch {
    // Keep the release page available when a specific package is missing.
  }
  return release;
}

function packageInfo(release, kind) {
  const tag = release.tag_name;
  if (!/^v\d/.test(tag) || !Array.isArray(release.assets)) return null;
  const name = packageName(tag, kind);
  const url = "https://github.com/" + official + "/releases/download/" + tag + "/" + name;
  const matches = release.assets.filter(a => a?.name === name);
  const asset = matches[0];
  if (matches.length !== 1 || asset.state !== "uploaded" || asset.browser_download_url !== url ||
      !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 1024 ** 3 ||
      typeof asset.digest !== "string" || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) return null;
  return { name, url, kind, size: asset.size, sha256: asset.digest.slice(7).toLowerCase() };
}

function createUpdateCheck(current, fetcher = globalThis.fetch, kind = "offline") {
  let allowed = null, sequence = 0;
  return {
    async check(repo) {
      const id = ++sequence;
      allowed = null;
      repo = repository(repo || official);
      const isOfficial = repo.toLowerCase() === official.toLowerCase();
      if (isOfficial) repo = official;
      const response = await fetcher("https://api.github.com/repos/" + repo + "/releases?per_page=30", {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "ANIKAI Desktop/" + current },
        signal: AbortSignal.timeout(10000), redirect: "error",
      });
      let available;
      if (isOfficial && parseVersion(current)?.[3] === 2 && [403, 429].includes(response.status)) {
        await response.body?.cancel();
        available = await latestStable(current, kind, fetcher);
      } else {
        if (!response.ok) throw Error("UPDATE_HTTP_" + response.status);
        const rows = await response.json();
        available = selectRelease(rows, current, repo);
        if (available && isOfficial) {
          const release = rows.find(r => !r?.draft && r?.tag_name === available.version);
          available.file = packageInfo(release, kind);
        }
      }
      if (id === sequence) allowed = available;
      return { current, available, official: isOfficial, kind };
    },
    open(url, openExternal) {
      if (!allowed || url !== allowed.url) throw Error("INVALID_RELEASE_URL");
      return openExternal(allowed.url);
    },
    file(tag) {
      if (!allowed?.file || tag !== allowed.version) throw Error("CHECK_AGAIN");
      return allowed.file;
    },
  };
}
module.exports = {
  parseVersion, compare, repository, selectRelease, createUpdateCheck,
  official, installation, packageName, fetchAsset, manifestName,
};
