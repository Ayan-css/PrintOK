# The Android app

One app, two jobs, and a phone can do either or both:

- **Remote**: the owner's phone. Cash orders, pausing, orders, alerts.
- **Print station**: a phone that stays in the shop and prints to a Wi-Fi
  printer, in place of a PC.

## Printing without a PC

`WatchService` runs `Station`, which does what the Windows agent does through the
same routes: it pairs with a code (which the app asks for and redeems itself),
collects paid jobs, verifies the checksum, prints, and reports.

The printer is spoken to directly over IPP (`print/`), with no driver and no
print dialog. Pages are drawn on the phone and sent as PWG Raster or, failing
that, Apple's URF, then PDF, then JPEG. A printer that accepts none of these
needs a driver, and so a PC.

A job is "Printed" when the *printer* says it finished, not when it was sent. If
paper runs out the job waits, the shop is told, and it carries on once the tray
is filled. After 18 minutes it is cancelled and handed to a person, before the
server's own 20-minute limit.

What it will not do quietly: print a colour order grey, or use paper the printer
does not have. Those are refused with the reason.

## Testing

Everything in `print/` is plain Kotlin with no Android in it.
`.github/workflows/android-remote.yml` walks through the app on an emulator
against the real API, with `ippeveprinter` as the Wi-Fi printer, then decodes
what that printer received (`android/tools/pages.py`) into pictures on the
`android-screens` branch.

## Releasing

The app needs one permanent signing key, kept out of this repository. How to make
it, back it up, add it to GitHub and publish is in the README, under
[Android app signing key](../README.md#android-app-signing-key).

Once it is set, a push to `main` that touches the app publishes `PrintOk.apk` to
the `android` release, which `/api/android-app` links to.
