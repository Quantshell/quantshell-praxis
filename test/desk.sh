#!/bin/bash
# Runs a command on a virtual screen (Linux) with a calculator open, for test/screen.test.js:
#   QSB_SCREEN_HOME=~/.quantshell-praxis test/desk.sh node --test test/screen.test.js
# It needs Xvfb, openbox, dbus-x11, at-spi2-core and gnome-calculator.
export DISPLAY=:78 QSB_CALCULATOR=1 GTK_MODULES=gail:atk-bridge LIBGL_ALWAYS_SOFTWARE=1
Xvfb :78 -screen 0 1280x800x24 >/dev/null 2>&1 & screen=$!
trap 'kill $screen' EXIT
sleep 1
dbus-run-session -- bash -c '
  (/usr/libexec/at-spi-bus-launcher --launch-immediately & openbox & sleep 1; gnome-calculator & xterm &) >/dev/null 2>&1
  sleep 4; "$@"; code=$?; pkill -P $$; exit $code' _ "$@" 2>&1 | grep -v "dbus-daemon\|portal\|pw.conf\|^$"
exit "${PIPESTATUS[0]}"
