#!/usr/bin/env bash
# Builds the Android TV app (WebView shell) without Gradle: aapt2 -> javac -> d8 -> zipalign -> apksigner.
# Usage:  bash android/build.sh [server URL]      (default: http://<LAN-IP of this PC>:8080/)
# Result: android/build/penguin-surf.apk
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/android"
OUT="$APP/build"

SDK="${ANDROID_HOME:-${LOCALAPPDATA:-$HOME}/Android/Sdk}"
BT="$(ls -d "$SDK"/build-tools/*/ | sort -V | tail -1)"
PLATFORM="$(ls -d "$SDK"/platforms/*/ | sort -V | tail -1)"
ANDROID_JAR="$PLATFORM/android.jar"
if [ -z "${JAVA_HOME:-}" ]; then
  JAVA_HOME="$(ls -d "/c/Program Files/Eclipse Adoptium/"jdk-* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$JAVA_HOME" ] || { echo "No JDK found (set JAVA_HOME)"; exit 1; }
export JAVA_HOME PATH="$JAVA_HOME/bin:$PATH"

URL="${1:-}"
if [ -z "$URL" ]; then
  IP="$(cd "$ROOT" && npx tsx -e "import('./server/net.ts').then(async m => console.log(m.pickLanIp(m.localIpv4(), await m.defaultRouteIp())))")"
  URL="http://$IP:8080/"
fi
echo "Server URL: $URL"

rm -rf "$OUT" && mkdir -p "$OUT/res/drawable-nodpi" "$OUT/gen/app/penguinsurf/tv" "$OUT/classes" "$OUT/dex"

# 1. Resources: generated banner/icon
node "$APP/make-icons.mjs" "$OUT/res/drawable-nodpi" >/dev/null
"$BT/aapt2" compile --dir "$OUT/res" -o "$OUT/res.zip"
"$BT/aapt2" link -I "$ANDROID_JAR" --manifest "$APP/AndroidManifest.xml" -o "$OUT/unsigned.apk" "$OUT/res.zip" --auto-add-overlay

# 2. Java -> dex
cat > "$OUT/gen/app/penguinsurf/tv/BuildConfig.java" <<EOF
package app.penguinsurf.tv;
final class BuildConfig { static final String DEFAULT_URL = "$URL"; }
EOF
javac --release 11 -encoding UTF-8 -nowarn -classpath "$ANDROID_JAR" -d "$OUT/classes" \
  "$APP/src/app/penguinsurf/tv/MainActivity.java" "$OUT/gen/app/penguinsurf/tv/BuildConfig.java"
CLASSES="$(cd "$OUT/classes" && find . -name '*.class' | sed 's|^\./||')"
(cd "$OUT/classes" && cmd //c "$(cygpath -w "$BT/d8.bat")" --min-api 24 --lib "$(cygpath -w "$ANDROID_JAR")" --output "$(cygpath -w "$OUT/dex")" $CLASSES)

# 3. Put dex into the APK, align, sign
python - "$OUT/unsigned.apk" "$OUT/dex/classes.dex" <<'EOF'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'a') as z:
    z.write(sys.argv[2], 'classes.dex')
EOF
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

KS="$APP/debug.keystore"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -storepass android -keypass android -alias surfer \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Penguin Surf Debug" >/dev/null 2>&1
fi
cmd //c "$(cygpath -w "$BT/apksigner.bat")" sign --ks "$(cygpath -w "$KS")" --ks-pass pass:android --ks-key-alias surfer \
  --out "$(cygpath -w "$OUT/penguin-surf.apk")" "$(cygpath -w "$OUT/aligned.apk")"

echo "OK: $OUT/penguin-surf.apk ($(du -h "$OUT/penguin-surf.apk" | cut -f1))"
