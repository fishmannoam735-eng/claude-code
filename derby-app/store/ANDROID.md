# Building the Android app (on your PC)

Needs Android Studio (free). The cloud can't download Google's Android tools, so the first build runs on a PC.

1. Get the repo branch `claude/derby-standalone-app`, open a terminal in `derby-app/`.
2. `npm ci` then `npm run android` (builds the game, copies it into the Android project, opens Android Studio).
3. In Android Studio: Build > Generate Signed App Bundle > Android App Bundle, create a new upload key and keep the key file and passwords safe (losing them blocks updates).
4. Upload the `.aab` in Google Play Console > Testing > Closed testing. New personal accounts need 12 testers for 14 days before Production.

iPhone: `npm run ios` on a Mac with Xcode, Apple Developer account ($99/year).
