# The Clockwork Conjurer — Android app

The whole game (`../dist/index.html`) is packed inside the APK by Capacitor: it plays offline, full
screen, keeps the screen on, and saves the story on the phone. No permissions.

## Build the APK

Needs JDK 21 and the Android SDK (platform 35, build-tools 35).

1. `npm install`
2. `npm run www` — builds the game and copies it to `www/index.html`
3. `npx cap sync android`
4. Put the SDK path in `android/local.properties` (`sdk.dir=...`)
5. Put the release key in `keystore.properties` (never commit it):

   ```
   storeFile=/path/to/clockwork-release.jks
   storePassword=...
   keyAlias=clockwork
   keyPassword=...
   ```
6. `cd android && ./gradlew assembleRelease`
   → `android/app/build/outputs/apk/release/app-release.apk`

Every update must be signed with the same key, or phones refuse to install it over the old one.
Raise `versionCode` in `android/app/build.gradle` for each new release.
