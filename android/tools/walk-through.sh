#!/bin/bash
# Runs the walk-through on the attached Android and brings the pictures back.
cd "$(dirname "$0")/../.."
id=store.printok.remote
adb install -r -t android/app/build/outputs/apk/debug/app-debug.apk
adb install -r -t android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell pm grant $id android.permission.POST_NOTIFICATIONS
# A build machine's phone is slow, and its own apps complain about that over ours.
adb shell settings put global hide_error_dialogs 1
sleep 20
adb shell input keyevent KEYCODE_HOME
adb shell settings put secure show_ime_with_hard_keyboard 0
adb logcat -c
adb shell am instrument -w -e password "$PASSWORD" $id.test/androidx.test.runner.AndroidJUnitRunner | tee shots/walk.txt
adb pull /sdcard/Android/data/$id/files/shots shots/screens
adb logcat -d | grep -E "AndroidRuntime|store.printok" | tail -200 > shots/logcat.txt

# The release build is shrunk, which can break what the debug build does not. It must at least open.
adb uninstall $id.test; adb uninstall $id
adb install shots/PrintOkRemote.apk
adb logcat -c
adb shell am start -W -n $id/.MainActivity | tee -a shots/walk.txt
sleep 6
adb exec-out screencap -p > shots/screens/release.png
adb logcat -d | grep -E "FATAL|AndroidRuntime" | tee -a shots/walk.txt
adb shell pidof $id && echo "release is running" | tee -a shots/walk.txt

grep -q "^OK (" shots/walk.txt && grep -q "release is running" shots/walk.txt
