#!/bin/sh
# Authorship guard. Everything in this repository is written as me, so a
# commit or PR that carries AI attribution, or a commit authored as an AI
# tool, is rejected.
#
#   check-attribution.sh message FILE      check one commit message file
#   check-attribution.sh range BASE HEAD   check every commit in BASE..HEAD
#   check-attribution.sh text              check stdin (PR title and body)
#   check-attribution.sh strip             print stdin without attribution lines

# Lines that attribute authorship to an AI tool.
TEXT_PATTERN='co-authored-by:.*(claude|anthropic)|noreply@anthropic\.com|generated (with|by):? *\[?claude|claude\.ai/code|claude\.com/claude-code|claude-session:'
# Author or committer identities that are not mine.
IDENT_PATTERN='claude|anthropic'

fail=0

check_text() { # $1 = label, stdin = text
  hits=$(grep -v '^#' | grep -inE "$TEXT_PATTERN")
  if [ -n "$hits" ]; then
    echo "error: $1 carries AI attribution:" >&2
    echo "$hits" | sed 's/^/    /' >&2
    fail=1
  fi
}

check_ident() { # $1 = label, $2 = "name <email>"
  if echo "$2" | grep -iqE "$IDENT_PATTERN"; then
    echo "error: $1 is \"$2\"; commits must be authored and committed as me." >&2
    fail=1
  fi
}

case "$1" in
  message)
    check_text "commit message" < "$2"
    check_ident "author" "$(git var GIT_AUTHOR_IDENT | sed 's/ [0-9]* [-+][0-9]*$//')"
    check_ident "committer" "$(git var GIT_COMMITTER_IDENT | sed 's/ [0-9]* [-+][0-9]*$//')"
    ;;
  range)
    for c in $(git rev-list "$2..$3"); do
      short=$(git rev-parse --short "$c")
      tmp=$(mktemp)
      git log -1 --format=%B "$c" > "$tmp"
      check_text "commit $short" < "$tmp"
      rm -f "$tmp"
      check_ident "commit $short author" "$(git log -1 --format='%an <%ae>' "$c")"
      check_ident "commit $short committer" "$(git log -1 --format='%cn <%ce>' "$c")"
    done
    ;;
  text)
    check_text "pull request title or description"
    ;;
  strip)
    # Drop every attribution line, then any blank or "---" separator lines
    # the footer leaves dangling at the end of the text.
    grep -viE "$TEXT_PATTERN" | awk '
      { sub(/\r$/, ""); line[NR] = $0 }
      END {
        n = NR
        while (n > 0 && line[n] ~ /^[ \t]*([-*_][ \t]*){3,}$|^[ \t]*$/) n--
        for (i = 1; i <= n; i++) print line[i]
      }'
    exit 0
    ;;
  *)
    echo "usage: $0 message FILE | range BASE HEAD | text | strip" >&2
    exit 2
    ;;
esac

if [ "$fail" -ne 0 ]; then
  echo "Remove the attribution (or fix the identity with git config user.name / user.email) and try again. See the Authorship section of the repo instructions." >&2
  exit 1
fi
exit 0
