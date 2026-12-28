#!/bin/bash
# Opens Praxis with stand-ins for the AI programs, to see what it asks them. No account and no AI is used:
#   test/try.sh
# It keeps its settings in a temporary folder. Press Ctrl+C to end it. It then prints what each program was asked.
cd "$(dirname "$0")/.." || exit 1
TRY="$(mktemp -d)"
mkdir "$TRY/bin"
for name in claude codex grok vibe-acp; do
  cat > "$TRY/bin/$name" <<END
#!/bin/sh
echo "$name \$*" >> "$TRY/asked"
case "\$*" in
  --version) echo "$name 1.2.3" ;;
  *"auth status"*) echo '{"loggedIn": true}' ;;
  *"login status"*) echo 'Logged in using a stand-in' ;;
  *) exit 1 ;;
esac
END
  chmod +x "$TRY/bin/$name"
done
trap : INT
PATH="$TRY/bin:$PATH" QUANTSHELL_PRAXIS_HOME="$TRY/home" node bin/quantshell-praxis.js --choose --port 47333 "$@"
printf '\nWhat the programs were asked:\n'
sort "$TRY/asked" | uniq -c
rm -r "$TRY"
