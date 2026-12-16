#!/usr/bin/env bash
# The Clockwork Conjurer on its own Netlify project (clockwork-conjurer.netlify.app):
# the game as the home page, the Android download page and the APK. Builds into dist-standalone/.
set -e
cd "$(dirname "$0")/.."
node build.mjs site
rm -rf dist-standalone && mkdir -p dist-standalone/downloads
cp -r dist-site/clockwork dist-standalone/
cp dist-site/clockwork.html dist-standalone/index.html
cp standalone/android.html standalone/netlify.toml dist-standalone/
APK=android-app/android/app/build/outputs/apk/release/app-release.apk
if [ -f "$APK" ]; then cp "$APK" dist-standalone/downloads/clockwork-conjurer.apk; else echo "no APK built: see android-app/README.md" >&2; fi
echo "dist-standalone/ is ready to upload to the clockwork-conjurer Netlify project"
