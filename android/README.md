# Peridot Sentinel for Android

The Trusted Web Activity opens `/portfolio` in the user's supported Android browser. The browser verifies the website and APK association before displaying the site fullscreen. Failed verification falls back to a Custom Tab with browser controls.

**Install the web app.** In Android Chrome, open the approved HTTPS site's `/portfolio` page and choose **More → Install Sentinel** when offered, or use Chrome's own install action. This installation is independent of the Android package.

## Prepare locally

From the repository root, use Node 22.18 or newer. Bubblewrap is isolated from the web application's npm workspaces.

```sh
npm ci --prefix android --ignore-scripts
npm --prefix android test
npm --prefix android run prepare:twa
```

Preparation uses Google's pinned `@bubblewrap/core` generator, the PWA manifest in `apps/web/public`, and the two 512px Sentinel icons. Its asset loader reads those three files from disk. No deployed PWA, Android SDK, signing key or credentials are needed to generate the Gradle project. The default output is `android/build/validation`, with package ID `finance.peridot.sentinel.validation` and launch URL `https://sentinel-validation.invalid/portfolio`. That hostname intentionally cannot resolve. Use this build to validate compilation. [Bubblewrap project](https://github.com/GoogleChromeLabs/bubblewrap)

For a release candidate, confirm the approved HTTPS origin, package ID and version with the release owner. The suggested base ID in `config.json` is `finance.peridot.sentinel`. To regenerate against the approved origin, set `SENTINEL_ANDROID_ORIGIN` and, if the final ID differs, `SENTINEL_ANDROID_PACKAGE_ID`. Run the same preparation command. Output goes to `android/build/release`. Regeneration replaces generated Gradle and Java files inside the selected output directory.

## Compile an unsigned APK and AAB

The generated project uses Gradle 8.11.1, Android Gradle Plugin 8.9.1, Android SDK 36 and a minimum Android API of 24. Install a compatible JDK 17 and a licensed Android SDK using Android Studio or the official command-line tools. Set `JAVA_HOME` and `ANDROID_HOME` to those installations. The initial compilation downloads the Gradle distribution and Android Maven dependencies. [Android SDK tools](https://developer.android.com/tools) · [Gradle and JDK compatibility](https://developer.android.com/build/jdks)

```sh
cd android/build/validation
./gradlew --no-daemon :app:assembleRelease :app:bundleRelease
```

Use `android/build/release` for the release candidate. The APK is `app/build/outputs/apk/release/app-release-unsigned.apk`. The app bundle is `app/build/outputs/bundle/release/app-release.aab`. The generated project includes no release signing configuration. Inspect package ID, launch activity, minimum SDK and target SDK with the installed Build Tools.

```sh
"$ANDROID_HOME/build-tools/36.0.0/aapt" dump badging app/build/outputs/apk/release/app-release-unsigned.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose app/build/outputs/apk/release/app-release-unsigned.apk
```

Expect signature verification to fail for this unsigned APK. Android requires a signed APK for installation. The release owner signs through the approved Android Studio or Play App Signing workflow. Use the organization's keystore provider, keep signing material outside the checkout, and verify the resulting APK with `apksigner verify --verbose --print-certs owner-signed.apk`. [Sign an Android app](https://developer.android.com/studio/publish/app-signing)

## Verify website ownership

Configure the website deployment with these public values after release approval.

| Variable | Value |
| --- | --- |
| `SENTINEL_ANDROID_ORIGIN` | Exact approved HTTPS origin, including its hostname. |
| `SENTINEL_ANDROID_PACKAGE_ID` | Same application ID as the APK. Defaults to the base ID in `config.json`. |
| `SENTINEL_ANDROID_CERT_SHA256` | SHA-256 app-signing certificate fingerprint, 32 colon-separated hex octets. Separate multiple approved certificates with commas. |

For a Play-distributed app, copy the **app signing key certificate** SHA-256 from Play Console's **App integrity / App signing** page. For an owner-distributed APK, use the SHA-256 certificate reported by `apksigner`; convert its digest to colon-separated octets. Upload certificates and locally generated debug keys can differ from the certificate on users' APKs.

The server returns the statement at `/.well-known/assetlinks.json` only for the configured release origin and valid certificate configuration. Other hosts and incomplete settings return HTTP 404. Expose that path over HTTPS with HTTP 200, JSON content type, direct access and no redirects. The manifest and both PNGs must also be public. With the same release variables set locally, run `node android/verify-host.mjs` to check the published assets and declaration. [Android association requirements](https://developer.android.com/training/app-links/configure-assetlinks) · [Chrome TWA verification](https://developer.chrome.com/docs/android/trusted-web-activity/quick-start)

## Verify on an Android device

Connect an authorized Android device or boot an emulator with a supported browser. Use an owner-signed APK for the release candidate, a test-only device and the approved website. Substitute its serial, package ID and APK path. The default `.invalid` package cannot verify a website or display the live portfolio.

```sh
adb devices -l
adb -s "$ANDROID_SERIAL" install -r "$SENTINEL_SIGNED_APK"
adb -s "$ANDROID_SERIAL" shell pm verify-app-links --re-verify "$SENTINEL_ANDROID_PACKAGE_ID"
adb -s "$ANDROID_SERIAL" shell pm get-app-links "$SENTINEL_ANDROID_PACKAGE_ID"
adb -s "$ANDROID_SERIAL" shell am start -n "$SENTINEL_ANDROID_PACKAGE_ID/.LauncherActivity"
adb -s "$ANDROID_SERIAL" exec-out screencap -p > sentinel-android-portfolio.png
```

The `pm` domain verification commands require Android 12 or later and may need a short wait before the result updates. Confirm the associated host is verified, `/portfolio` actually loads, and Chrome's address bar is absent. Also check offline handling, Back, light/dark appearance and returning from an installed wallet using a test account. Capture those actual device screens separately from responsive web previews. A signed APK opens with browser controls until its certificate and origin verify. [Android App Links verification](https://developer.android.com/training/app-links/verify-android-applinks)

## Local verification on December 1, 2026

Bubblewrap 1.28.1 generated the validation project using the checked-in icons and manifest. The generated Gradle file uses the separate validation package, `/portfolio` and API 36. The launcher declares an auto-verified HTTPS intent. The default status and navigation bars are white with dark-mode variants. Four tests passed for local preparation, release configuration and the DAL route.

The unsigned Gradle build reached Gradle 8.11.1 on a checksum-verified temporary Temurin JDK 17. The local sandbox refused Gradle's internal server socket with `java.net.SocketException: Operation not permitted`. No Android SDK, accepted SDK license record, adb or AVD was available on this machine. APK/AAB compilation, signing, native screenshots and device verification remain pending. A read of the previously documented Vercel host returned HTTP 404 for the PWA manifest, standard icon and DAL document on this date.
