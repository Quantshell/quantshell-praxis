#!/bin/bash
# Double-click this file on a Mac to open the program.
# It can be opened through a link, for example on the desktop.
cd "$(dirname "$(readlink -f "$0" 2>/dev/null || echo "$0")")" || exit 1
NAME="$(sed -n "s/^export const NAME = '\(.*\)';/\1/p" web/name.js)"
NEEDS=20
NODE=26.15.1
HERE="${QUANTSHELL_PRAXIS_HOME:-$HOME/.quantshell-praxis}"
OLD="$HOME/.quantshell-build" # its name before 0.8
if [ -z "$QUANTSHELL_PRAXIS_HOME" ] && [ -d "$OLD" ] && [ ! -L "$OLD" ] && [ ! -e "$HERE" ]; then mv "$OLD" "$HERE" && ln -s "$HERE" "$OLD"; fi
OWN="$HERE/node-$NODE"

# An app starts this file with --app. It has no terminal, so macOS shows the messages in windows.
APP=; case " $* " in *" --app "*) APP=1 ;; esac
# What macOS answers about a window goes to start.log, so that a window that fails leaves a trace.
keep() { ( umask 077; mkdir -p "$HERE" && cat >> "$HERE/start.log" ); }
window() { /usr/bin/osascript "$@" 2>&1 >/dev/null | keep; return "${PIPESTATUS[0]}"; }
say() { # title, text
  echo "$1"; echo "$2"
  if [ -n "$APP" ]; then
    echo "$1 $2" | keep
    window -e 'on run argv' -e 'display alert (item 1 of argv) message (item 2 of argv)' -e 'end run' "$1" "$2"
  fi
}

# A double-click gives a short PATH, so look in the usual places, and take the first Node that is new enough.
find_node() {
  local one major
  for one in "$(command -v node)" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node" "$HOME/.local/bin/node" \
    "$HOME"/.nvm/versions/node/*/bin/node "$HOME/.local/share/mise/shims/node" "$HOME/.asdf/shims/node" \
    "$HOME/Library/Application Support/fnm/node-versions"/*/installation/bin/node "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node "$OWN/bin/node"; do
    [ -x "$one" ] || continue
    major="$("$one" -p 'process.versions.node.split(".")[0]' 2>/dev/null)"
    if [ "${major:-0}" -ge "$NEEDS" ] 2>/dev/null; then echo "$one"; return 0; fi
  done
  return 1
}

# Node from nodejs.org, in our own folder: nothing else on the Mac changes.
get_node() {
  local name sum file
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) name=darwin-arm64 sum=61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515 ;;
    Darwin-x86_64) name=darwin-x64 sum=e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32 ;;
    Linux-x86_64) name=linux-x64 sum=1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd ;;
    *) return 1 ;;
  esac
  rm -rf "$OWN" "$OWN.part"
  mkdir -p "$OWN.part" || return 1
  file="$OWN.part/node.tar.gz"
  curl -fL --progress-bar -o "$file" "https://nodejs.org/dist/v$NODE/node-v$NODE-$name.tar.gz" || return 1
  if [ "$({ shasum -a 256 "$file" 2>/dev/null || sha256sum "$file"; } | cut -d' ' -f1)" != "$sum" ]; then
    echo "The download is not the file that was expected."; rm -rf "$OWN.part"; return 1
  fi
  tar -xzf "$file" -C "$OWN.part" --strip-components 1 && rm "$file" && mv "$OWN.part" "$OWN"
}

node="$(find_node)"
if [ -z "$node" ]; then
  if [ -n "$APP" ]; then
    window -e 'on run argv' -e 'display dialog (item 1 of argv) buttons {"Stop", "Download"} default button "Download" cancel button "Stop"' -e 'end run' \
      "$NAME needs Node $NEEDS or later, and this Mac does not have it. It can download Node $NODE from nodejs.org now (about 60 MB, 200 MB on disk). It goes in $OWN and changes nothing else." || exit 1
  else
    echo "$NAME needs Node $NEEDS or later, and this Mac does not have it."
    echo "It can download Node $NODE from nodejs.org now (about 60 MB, 200 MB on disk). It goes in"
    echo "  $OWN"
    echo "and changes nothing else. To remove it, delete that folder."
    echo
    read -r -p "Press Return to download it, or type n to stop: " reply || exit 1
    case "$reply" in [nN]*) echo "Stopped. You can also install Node from https://nodejs.org, then open this file again."; exit 1 ;; esac
  fi
  if ! get_node || ! node="$(find_node)"; then
    say "Node could not be downloaded." "Check your connection and open $NAME again, or install Node from https://nodejs.org."
    exit 1
  fi
fi
if ! git --version >/dev/null 2>&1; then
  say "$NAME needs git." "Your Mac now offers to install the command line developer tools, which have it. Press Install. When it is finished, open $NAME again."
  exit 1
fi
[ -n "$APP" ] || clear 2>/dev/null
exec "$node" bin/quantshell-praxis.js --choose "$@"
