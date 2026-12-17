#!/usr/bin/env bash
# Validate the candidate before starting an isolated Android 15 test device.
set -euo pipefail
pushd candidate
apk=ANIKAI-8.5.0-Android.apk
sha256sum -c SHA256-Android.txt
export PATH="$ANDROID_HOME/build-tools/36.0.0:$PATH"
apksigner verify --verbose --print-certs "$apk" > "$RUNNER_TEMP/certificate"
grep 'Signer #1 certificate SHA-256 digest: fd7513292475cb1dba6229ca9a89474b61713d06aa7dbb289cfbaf23b7ccbf89' "$RUNNER_TEMP/certificate"
grep 'Number of signers: 1' "$RUNNER_TEMP/certificate"
zipalign -c -p 4 "$apk"
for file in guest.html guest.css guest.js playback.js; do
  unzip -p "$apk" "assets/guest/$file" | cmp - "../mobile/$file"
done
node ../scripts/build-guest.cjs "$RUNNER_TEMP/guest-compiled" --android
for file in direct.html direct.js; do
  unzip -p "$apk" "assets/guest/$file" | cmp - "$RUNNER_TEMP/guest-compiled/$file"
done
unzip -p "$apk" assets/voices.mjs | cmp - ../src/voices.mjs
unzip -p "$apk" assets/app.js | cmp - ../android/web/app.js
aapt dump badging "$apk" | grep "name='app.anikai.mobile.next' versionCode='80500'"
popd

export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
export ANDROID_USER_HOME="$RUNNER_TEMP/android-user"
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME"
echo "ANDROID_AVD_HOME=$ANDROID_AVD_HOME" >> "$GITHUB_ENV"
echo "ANDROID_USER_HOME=$ANDROID_USER_HOME" >> "$GITHUB_ENV"
sudo chown "$USER" /dev/kvm
sdkmanager --install 'system-images;android-35;google_apis;x86_64' emulator > "$RUNNER_TEMP/sdk.log"
echo no | avdmanager create avd --name AnikaiTest --path "$ANDROID_AVD_HOME/AnikaiTest.avd" --package 'system-images;android-35;google_apis;x86_64' --device pixel_6
test -f "$ANDROID_AVD_HOME/AnikaiTest.avd/config.ini"
printf 'avd.ini.encoding=UTF-8\npath=%s/AnikaiTest.avd\ntarget=android-35\n' "$ANDROID_AVD_HOME" > "$ANDROID_AVD_HOME/AnikaiTest.ini"
emulator -list-avds | grep -Fx AnikaiTest

export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
echo "$ANDROID_HOME/platform-tools" >> "$GITHUB_PATH"
adb start-server
emulator -accel-check
emulator -avd AnikaiTest -no-snapshot -no-boot-anim -no-window -gpu swiftshader -camera-back none -camera-front none -memory 3072 > "$RUNNER_TEMP/emulator.log" 2>&1 &
emulator_pid=$!
sleep 5
kill -0 "$emulator_pid" || { tail -30 "$RUNNER_TEMP/emulator.log"; exit 1; }
timeout 120 adb wait-for-device || { tail -25 "$RUNNER_TEMP/emulator.log"; exit 1; }
for i in {1..100}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]]; then break; fi
  sleep 2
done
if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" != 1 ]]; then tail -30 "$RUNNER_TEMP/emulator.log"; exit 1; fi
adb shell input keyevent 82
adb shell settings put secure immersive_mode_confirmations confirmed
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put system screen_off_timeout 600000
if [[ -f previous/ANIKAI-8.4.0-Android.apk ]]; then
  (cd previous && sha256sum -c SHA256-Android.txt)
  adb install previous/ANIKAI-8.4.0-Android.apk
fi
adb install -r candidate/ANIKAI-8.5.0-Android.apk
