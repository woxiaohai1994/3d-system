#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
tools="${ANDROID_HOME:?请设置 ANDROID_HOME}/build-tools/35.0.0"
android="$ANDROID_HOME/platforms/android-35/android.jar"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
sign="${OAK_SIGN_DIR:-$HOME/.local/share/oak-roam}"
mkdir -p "$work"/{res/drawable,classes} "$sign"
chmod 700 "$sign"
if [[ ! -f "$sign/release.jks" ]]; then
  (umask 077; openssl rand -hex 32 >"$sign/password")
  keytool -genkeypair -keystore "$sign/release.jks" -storepass:file "$sign/password" -alias roam -keyalg RSA -keysize 3072 -validity 8000 -dname 'CN=Oak Roam Local'
fi
sips -Z 192 ../roam-ios/Assets.xcassets/AppIcon.appiconset/Camera.png --out "$work/res/drawable/camera.png" >/dev/null
"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$android" --manifest AndroidManifest.xml -o "$work/app.apk" "$work/res.zip"
javac --release 11 -classpath "$android" -d "$work/classes" Roam.java
"$tools/d8" --min-api 28 --lib "$android" --output "$work" "$work/classes/studio/oakstage/roam/"*.class
(cd "$work"; zip -q app.apk classes.dex)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$sign/release.jks" --ks-pass "file:$sign/password" --out "$work/signed.apk" "$work/aligned.apk"
"$tools/apksigner" verify "$work/signed.apk"
cp "$work/signed.apk" ../editor/public/oak-roam.apk
