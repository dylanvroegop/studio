#!/usr/bin/env bash
set -euo pipefail
cd android-widgets
gradle installDebug installDebugAndroidTest
package=nl.calvora.widgets.debug
runner="$package.test/androidx.test.runner.AndroidJUnitRunner"
adb shell appwidget grantbind --package "$package"
run_case() {
  output=$(adb shell am instrument -w -e class "nl.calvora.widgets.DeviceTest#$1" "$runner")
  echo "$output"
  grep -Fq 'OK (1 test)' <<< "$output"
}
adb shell wm density 420
adb shell wm size 884x2260
run_case multipleWidgets
adb shell wm size 2152x2260
run_case multipleWidgets
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
run_case offlineAndPrepareReboot
adb reboot
adb wait-for-device
for i in $(seq 1 120); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; then break; fi
  sleep 2
done
adb shell input keyevent 82
run_case afterReboot
adb shell cmd connectivity airplane-mode disable
adb shell svc wifi enable
adb shell svc data enable