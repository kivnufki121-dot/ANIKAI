#!/usr/bin/env bash
# Build the universal APK with Android SDK 36. Signing material stays outside git.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
tools="$sdk/build-tools/36.0.0"
platform="$sdk/platforms/android-36/android.jar"
out="${ANDROID_OUT:-$PWD/android/build}"
build=$(mktemp -d)
trap 'rm -rf -- "$build"' EXIT
mkdir -p "$out" "$build"/{classes,assets/guest,dex}
cp -R android/web/. "$build/assets/"
node scripts/build-guest.cjs "$build/assets/guest" --android
cp src/voices.mjs "$build/assets/"
cp -R public/art public/fonts "$build/assets/"
cp mobile/icon.svg "$build/assets/"
cp mobile/guest.{html,css,js} mobile/playback.js mobile/icon.svg "$build/assets/guest/"
node --input-type=module -e 'import {offlineTitles} from "./src/media-tools.mjs"; console.log("const offlineTitles = "+JSON.stringify(offlineTitles)+";")' > "$build/assets/selection.js"
"$tools/aapt2" compile --dir android/res -o "$build/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml -A "$build/assets" \
  -o "$build/app.apk" "$build/resources.zip"
if command -v javac >/dev/null; then compiler=(javac); else compiler=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${compiler[@]}" -g:none -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
  -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d "$build/classes" android/src/app/anikai/mobile/*.java
"$tools/d8" --release --min-api 26 --lib "$platform" --output "$build/dex" "$build"/classes/app/anikai/mobile/*.class
(cd "$build/dex" && zip -q -X "$build/app.apk" classes.dex)
"$tools/zipalign" -f -p 4 "$build/app.apk" "$out/unsigned.apk"
if [[ -z "${KEYSTORE:-}" ]]; then echo "Unpublished build at $out/unsigned.apk"; exit 0; fi
apk="$out/ANIKAI-8.4.0-Android.apk"
"$tools/apksigner" sign --ks "$KEYSTORE" --ks-key-alias anikai \
  --ks-pass "file:${ANDROID_KEY_DIR:?Set ANDROID_KEY_DIR}/password" --v4-signing-enabled false \
  --out "$apk" "$out/unsigned.apk"
"$tools/apksigner" verify --verbose --print-certs "$apk"
"$tools/zipalign" -c -p 4 "$apk"
(cd "$out" && sha256sum ANIKAI-8.4.0-Android.apk > SHA256-Android.txt && cat SHA256-Android.txt)
