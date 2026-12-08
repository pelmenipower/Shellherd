#!/usr/bin/env bash
# Docker installer for the Shellherd storage and rendezvous server. Run as root (/opt) or as a normal user in the docker group.
# Everything lives in functions and main runs last: Bash reads scripts piece by piece (curl | bash).
# Every external command that could read stdin gets </dev/null: under curl | bash stdin is the rest of this script.
set -euo pipefail

REPO_URL=https://github.com/pelmenipower/Shellherd
API_URL=https://api.github.com/repos/pelmenipower/Shellherd/releases/latest
SIGNER_IDENTITY=$REPO_URL/.github/workflows/release.yml@refs/heads/main
OIDC_ISSUER=https://token.actions.githubusercontent.com
IMAGE_NAME=ghcr.io/pelmenipower/shellherd-server
VERSION_RE='^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'
ORIGIN_RE='^https://[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:[1-9][0-9]{0,4})?$'
USER_RE='^[a-zA-Z0-9_.-]{1,64}$'
PORT_RE='^[1-9][0-9]{3,4}$' # plus numeric check 1024..65535
DIR_RE='^/[A-Za-z0-9._/-]{1,200}$' # plus: no ".." segment, not a symlink
IMAGE_REF_RE='^[a-z0-9][a-z0-9._/-]{0,200}(:[A-Za-z0-9._-]{1,128})?(@sha256:[a-f0-9]{64})?$'
SERVER_IMAGE_LINE_RE='^ghcr\.io/pelmenipower/shellherd-server:v([0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4})@(sha256:[a-f0-9]{64})$'
CONF=shellherd-server.conf

arg_origin=''
arg_local=0
arg_port=''
arg_user=''
arg_dir=''
arg_version=''
arg_image=''
mode=''
origin=''
port=8787
account=shellherd
image=''
version=''
dir=''
work_dir=''
tmp_file=''
stored_origin=''
origin_changed=0
have_conf=0
seen=' '
c_mode=''
c_origin=''
c_port=''
c_account=''
c_image=''
c_version=''

fail() { printf 'Shellherd: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }

usage() {
  cat <<'EOF'
Shellherd-Server (Docker) installieren oder aktualisieren

  bash install-server.sh --origin https://sync.example.home   Betrieb hinter HTTPS-Proxy oder tailscale serve
  bash install-server.sh --local                              Schnelltest nur auf diesem Rechner
  bash install-server.sh                                      Vorhandene Installation aktualisieren

Optionen:
  --port N          Port auf 127.0.0.1 (Standard 8787, 1024–65535)
  --user NAME       Server-Benutzername beim ersten Lauf (Standard shellherd)
  --dir PFAD        Zielordner (Standard /opt/shellherd-server als root, sonst ~/shellherd-server)
  --version x.y.z   Bestimmtes Release statt des neuesten
  --image REF       Lokales Image ohne Download und Prüfung (nur für Tests)

Das Image wird gegen die signierten SHA256SUMS des Releases geprüft,
mit cosign zusätzlich seine Sigstore-Signatur.
Der Installer fragt nie nach einem Passwort und gibt keines aus.
EOF
}

on_exit() {
  local status=$?
  trap - EXIT
  [[ -z $work_dir ]] || rm -rf -- "$work_dir"
  [[ -z $tmp_file ]] || rm -f -- "$tmp_file"
  exit "$status"
}

valid_origin() { # valid_origin <origin without trailing slash>
  local o=$1
  [[ $o =~ $ORIGIN_RE ]] || return 1
  [[ $o != *:443 ]] || return 1
  if [[ $o =~ :([0-9]+)$ ]]; then ((10#${BASH_REMATCH[1]} <= 65535)) || return 1; fi
  return 0
}

valid_port() {
  [[ $1 =~ $PORT_RE ]] || return 1
  ((10#$1 >= 1024 && 10#$1 <= 65535))
}

valid_dir() {
  [[ $1 =~ $DIR_RE ]] || return 1
  [[ /$1/ != *'/../'* ]] || return 1
  return 0
}

take_once() { # take_once <arg>: every option at most once
  [[ $seen != *" $1 "* ]] || fail "Argument doppelt angegeben: $1"
  seen="$seen$1 "
}

parse_args() {
  while (($#)); do
    case "$1" in
      --origin|--port|--user|--dir|--version|--image)
        (($# >= 2)) || fail "Wert für $1 fehlt."
        take_once "$1"
        case "$1" in
          --origin)
            arg_origin=${2%/}
            valid_origin "$arg_origin" ||
              fail 'Ungültige Origin: nur https://host[:port] in Kleinbuchstaben, ohne Pfad und ohne :443.' ;;
          --port)
            valid_port "$2" || fail 'Ungültiger Port: erlaubt sind 1024 bis 65535.'
            arg_port=$2 ;;
          --user)
            [[ $2 =~ $USER_RE ]] || fail 'Ungültiger Benutzername: 1–64 Zeichen aus Buchstaben, Ziffern, _ . -'
            arg_user=$2 ;;
          --dir)
            arg_dir=$2
            while [[ $arg_dir == */ && $arg_dir != / ]]; do arg_dir=${arg_dir%/}; done
            valid_dir "$arg_dir" || fail 'Der Zielordner muss ein absoluter Pfad ohne Leerzeichen und ohne .. sein.' ;;
          --version)
            arg_version=${2#v}
            [[ $arg_version =~ $VERSION_RE ]] || fail 'Ungültige Release-Version.' ;;
          --image)
            [[ $2 =~ $IMAGE_REF_RE ]] || fail 'Ungültige Image-Referenz.'
            arg_image=$2 ;;
        esac
        shift 2 ;;
      --local) take_once --local; arg_local=1; shift ;;
      -h|--help) usage; exit 0 ;;
      *) fail "Unbekanntes Argument: $1" ;;
    esac
  done
  [[ -z $arg_origin || $arg_local == 0 ]] || fail '--origin und --local können nicht kombiniert werden.'
  [[ -z $arg_image || -z $arg_version ]] || fail '--image und --version können nicht kombiniert werden.'
  if [[ $seen == *' --dir '* ]]; then
    dir=$arg_dir
  else
    if ((EUID == 0)); then dir=/opt/shellherd-server; else dir=${HOME:-}/shellherd-server; fi
    valid_dir "$dir" || fail 'Der Standardordner ist ungeeignet; bitte --dir angeben.'
  fi
  [[ ! -L $dir ]] || fail 'Der Zielordner darf kein symbolischer Link sein.'
}

corrupt() { fail "$CONF ist beschädigt; Installer mit --origin oder --local neu ausführen."; }

read_conf() { # strict line parser; the file is never sourced
  local line key value
  seen=' '
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ -z $line || $line == '#'* ]]; then continue; fi
    [[ $line =~ ^(MODE|ORIGIN|PORT|ACCOUNT|IMAGE|VERSION)=(.*)$ ]] || corrupt
    key=${BASH_REMATCH[1]}
    value=${BASH_REMATCH[2]}
    [[ $seen != *" $key "* ]] || corrupt
    seen="$seen$key "
    case "$key" in
      MODE) c_mode=$value ;;
      ORIGIN) c_origin=$value ;;
      PORT) c_port=$value ;;
      ACCOUNT) c_account=$value ;;
      IMAGE) c_image=$value ;;
      VERSION) c_version=$value ;;
    esac
  done <"$dir/$CONF"
  for key in MODE ORIGIN PORT ACCOUNT IMAGE VERSION; do
    [[ $seen == *" $key "* ]] || corrupt
  done
  [[ $c_mode == local || $c_mode == proxy ]] || corrupt
  valid_port "$c_port" || corrupt
  if [[ $c_mode == local ]]; then
    [[ $c_origin == "http://127.0.0.1:$c_port" ]] || corrupt
  else
    valid_origin "$c_origin" || corrupt
  fi
  [[ $c_account =~ $USER_RE ]] || corrupt
  [[ $c_image =~ $IMAGE_REF_RE ]] || corrupt
  [[ $c_version =~ $VERSION_RE || $c_version == local ]] || corrupt
}

resolve_mode() {
  if [[ -f $dir/$CONF ]]; then
    have_conf=1
    read_conf
    stored_origin=$c_origin
  fi
  if [[ -z $arg_origin && $arg_local == 0 && $have_conf == 0 ]]; then
    fail 'Beim ersten Lauf --origin oder --local angeben.'
  fi
  if [[ $have_conf == 0 && -e $dir/compose.yaml ]]; then
    fail "$dir enthält eine fremde compose.yaml; anderen Ordner mit --dir wählen."
  fi
  if [[ -n $arg_origin ]]; then
    mode=proxy
    origin=$arg_origin
  elif ((arg_local)); then
    mode=local
  else
    mode=$c_mode
    origin=$c_origin
  fi
  if [[ -n $arg_port ]]; then
    port=$arg_port
  elif ((have_conf)); then
    port=$c_port
  fi
  if [[ $mode == local ]]; then origin=http://127.0.0.1:$port; fi
  if ((have_conf)); then account=$c_account; fi
  if ((have_conf == 0)) && [[ -n $arg_user ]]; then account=$arg_user; fi
  if ((have_conf)) && [[ $origin != "$stored_origin" ]]; then
    origin_changed=1 # announced in main, after the environment checks and the lock
  fi
}

major_of() { # major_of <version string>; prints the leading number or nothing
  local v=${1#v}
  v=${v%%.*}
  [[ $v =~ ^[0-9]{1,6}$ ]] || return 1
  printf '%s' "$((10#$v))"
}

check_environment() {
  local tools=(curl sha256sum mktemp flock awk) command engine compose major
  [[ $(uname -s) == Linux ]] || fail 'Dieser Installer unterstützt Linux.'
  if [[ -z $arg_version && -z $arg_image ]]; then tools+=(python3); fi
  for command in "${tools[@]}"; do
    command -v "$command" >/dev/null || fail "Benötigtes Programm fehlt: $command"
  done
  command -v docker >/dev/null || fail 'Docker fehlt. Bitte Docker Engine ab Version 28 installieren.'
  docker info >/dev/null 2>&1 </dev/null ||
    fail 'Docker nicht erreichbar. Als root ausführen oder den Benutzer in die Gruppe docker aufnehmen.'
  engine=$(docker version --format '{{.Server.Version}}' </dev/null 2>/dev/null) || engine=''
  major=$(major_of "$engine") || major=0
  ((major >= 28)) ||
    fail "Docker Engine ab Version 28 erforderlich (gefunden: ${engine:-unbekannt}). Ältere Versionen lassen Rechner im selben Netz an 127.0.0.1 vorbei auf veröffentlichte Ports zu."
  compose=$(docker compose version --short </dev/null 2>/dev/null) || compose=''
  major=$(major_of "$compose") || major=0
  ((major >= 2)) || fail 'Docker Compose v2 oder neuer erforderlich (docker compose).'
}

acquire_lock() {
  local lock_dir
  if ((EUID == 0)); then
    # Root must not use a world-writable directory: another user could pre-create and hold the lock.
    if [[ -d /run/lock ]]; then lock_dir=/run/lock; else lock_dir=/run; fi
  else
    lock_dir=${XDG_RUNTIME_DIR:-/tmp}
  fi
  exec 9>>"$lock_dir/shellherd-server-install-$(id -u).lock"
  flock -n 9 || fail 'Ein anderer Shellherd-Server-Installer läuft bereits.'
}

download() { # download <url> <file>
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 600 \
    "$1" -o "$2" </dev/null
}

fetch() { # fetch <asset name> from the release of $version into the work dir
  download "$REPO_URL/releases/download/v$version/$1" "$work_dir/$1"
}

latest_version() {
  local tag
  tag=$(curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 600 "$API_URL" </dev/null |
    python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])') ||
    fail 'Die neueste Version konnte nicht ermittelt werden.'
  printf '%s' "${tag#v}"
}

expected_sum() { # expected_sum <asset>; prints the one matching checksum
  local sum
  sum=$(awk -v asset="$1" '$2 == asset { print $1; count++ } END { if (count != 1) exit 1 }' "$work_dir/SHA256SUMS") ||
    return 1
  [[ $sum =~ ^[a-fA-F0-9]{64}$ ]] || return 1
  printf '%s' "$sum"
}

verify_asset() { # verify_asset <asset>
  local expected
  expected=$(expected_sum "$1") || fail "Keine eindeutige Prüfsumme für $1 im Release."
  printf '%s  %s\n' "$expected" "$work_dir/$1" | sha256sum --check --status ||
    fail "Prüfsumme von $1 stimmt nicht überein."
}

verify_signature() {
  if command -v cosign >/dev/null 2>&1; then
    if fetch SHA256SUMS.sigstore.json; then
      cosign verify-blob --bundle "$work_dir/SHA256SUMS.sigstore.json" \
        --certificate-identity "$SIGNER_IDENTITY" \
        --certificate-oidc-issuer "$OIDC_ISSUER" \
        "$work_dir/SHA256SUMS" </dev/null >/dev/null 2>&1 ||
        fail 'Die Signatur von SHA256SUMS ist ungültig. Nichts wurde installiert.'
      say 'Signatur geprüft (Sigstore)'
    else
      say 'Dieses Release hat keine Sigstore-Signatur; nur Prüfsummen.'
    fi
  else
    say 'cosign nicht gefunden: nur Prüfsummen (siehe README, Abschnitt „Verify a download“)'
  fi
}

resolve_image() { # everything here happens before anything is written to $dir
  local lines=() digest
  if [[ -n $arg_image ]]; then
    docker image inspect "$arg_image" >/dev/null 2>&1 </dev/null || fail "Lokales Image nicht gefunden: $arg_image"
    say "Lokales Image ohne Prüfung: $arg_image"
    image=$arg_image
    version=local
    return 0
  fi
  version=$arg_version
  [[ -n $version ]] || version=$(latest_version)
  [[ $version =~ $VERSION_RE ]] || fail 'Ungültige Release-Version.'
  fetch SHA256SUMS || fail 'Release-Prüfsummen fehlen; Installation abgebrochen.'
  verify_signature
  fetch server-image.txt || fail 'Dieses Release enthält kein Server-Image (erst ab Shellherd 0.34.0).'
  verify_asset server-image.txt
  mapfile -t lines <"$work_dir/server-image.txt"
  ((${#lines[@]} == 1)) || fail 'server-image.txt ist ungültig.'
  [[ ${lines[0]} =~ $SERVER_IMAGE_LINE_RE ]] || fail 'server-image.txt ist ungültig.'
  [[ ${BASH_REMATCH[1]} == "$version" ]] || fail 'server-image.txt ist ungültig.'
  digest=${BASH_REMATCH[2]}
  image=$IMAGE_NAME@$digest
  if command -v cosign >/dev/null 2>&1; then
    cosign verify --certificate-identity "$SIGNER_IDENTITY" --certificate-oidc-issuer "$OIDC_ISSUER" \
      "$image" </dev/null >/dev/null 2>&1 ||
      fail 'Die Signatur des Server-Images ist ungültig oder nicht abrufbar. Nichts wurde geändert.'
    say 'Image-Signatur geprüft (Sigstore)'
  fi
  docker pull "$image" </dev/null >/dev/null || fail "Das Image konnte nicht geladen werden: $image"
}

write_compose() { # prints compose.yaml; only already validated values are substituted
  cat <<EOF
# Generated by install-server.sh. Re-run the installer instead of editing this file.
services:
  server:
    image: $image
    restart: unless-stopped
    init: true
    user: "1000:1000"
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
    mem_limit: 512m
    cpus: 1.0
    environment:
      # Public origin as clients reach it. Proofs are bound to it.
      SHELLHERD_SERVER_ORIGIN: "$origin"
EOF
  if [[ $mode == proxy ]]; then
    cat <<'EOF'
      # Behind the host reverse proxy: the proxy reaches the container from the gateway of the fixed network below.
      SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"
EOF
  else
    cat <<'EOF'
      # No SHELLHERD_SERVER_TRUSTED_PROXY: without a proxy, X-Forwarded-For must never count.
EOF
  fi
  cat <<EOF
    ports:
      - "127.0.0.1:$port:8787"
    volumes:
      - server-data:/data
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 20s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
EOF
  if [[ $mode == proxy ]]; then
    cat <<'EOF'
networks:
  default:
    ipam:
      config:
        - subnet: 172.31.87.0/24
          gateway: 172.31.87.1
EOF
  fi
  cat <<'EOF'
volumes:
  server-data:
EOF
}

write_conf() {
  printf '%s\n' '# Written by install-server.sh. Not read by Docker Compose.'
  printf 'MODE=%s\n' "$mode"
  printf 'ORIGIN=%s\n' "$origin"
  printf 'PORT=%s\n' "$port"
  printf 'ACCOUNT=%s\n' "$account"
  printf 'IMAGE=%s\n' "$image"
  printf 'VERSION=%s\n' "$version"
}

store() { # store <file name> <writer function>: atomic tmp + mv
  tmp_file=$(mktemp "$dir/.$1.XXXXXX" </dev/null) || fail "In $dir kann nicht geschrieben werden."
  "$2" >"$tmp_file"
  chmod 644 "$tmp_file"
  mv -f -- "$tmp_file" "$dir/$1"
  tmp_file=''
}

write_files() {
  if [[ ! -d $dir ]]; then
    mkdir -p -- "$dir" || fail "Der Zielordner konnte nicht angelegt werden: $dir"
    chmod 755 "$dir"
  fi
  store compose.yaml write_compose
  store "$CONF" write_conf
}

setup_account() {
  local compose=(docker compose -f "$dir/compose.yaml")
  # Creates network, volume and container without starting: network or daemon problems surface here, not as a failed test.
  "${compose[@]}" up --no-start </dev/null || up_failed
  if "${compose[@]}" run --rm -T --entrypoint test server -f /data/server.json </dev/null; then
    say 'Konfiguration vorhanden, init übersprungen.'
    if [[ -n $arg_user && $arg_user != "$account" ]]; then
      say "--user wird ignoriert: Das Serverkonto „$account“ besteht bereits."
    fi
  else
    if [[ -n $arg_user && $arg_user != "$account" ]]; then
      account=$arg_user
    fi
    "${compose[@]}" run --rm -T server init --generated "$account" </dev/null ||
      fail 'Die Einrichtung des Serverkontos ist fehlgeschlagen.'
    store "$CONF" write_conf # only now: a failed init must not leave a wrong account name in the state file
  fi
}

up_failed() { fail "docker compose up ist fehlgeschlagen (Port 127.0.0.1:$port belegt? Im Proxy-Modus wird zusätzlich das Netz 172.31.87.0/24 gebraucht)."; }

start_server() {
  local compose=(docker compose -f "$dir/compose.yaml") body attempt ok=0
  "${compose[@]}" up -d </dev/null || up_failed
  for ((attempt = 0; attempt < 60; attempt++)); do
    body=$(curl --fail --silent --max-time 2 --proto '=http' "http://127.0.0.1:$port/v1/info" </dev/null) || body=''
    if [[ $body == *'"rendezvous":true'* && $body == *"\"origin\":\"$origin\""* ]]; then ok=1; break; fi
    sleep 0.5 </dev/null
  done
  if ((ok == 0)); then
    "${compose[@]}" logs --tail 40 server </dev/null || true
    fail "Der Server antwortet nicht auf http://127.0.0.1:$port/v1/info. Der Container bleibt für die Diagnose stehen."
  fi
}

print_summary() {
  local c="docker compose -f $dir/compose.yaml"
  if [[ $mode == proxy ]]; then
    say "Shellherd-Server läuft: $origin (Ordner $dir, Port 127.0.0.1:$port)"
  else
    say "Shellherd-Server läuft: $origin (Ordner $dir, nur auf diesem Rechner)"
  fi
  say "Serverpasswort für Benutzer „$account“ lesen (die Datei verschwindet nach der ersten Einschreibung):"
  say "  $c run --rm -T --entrypoint cat server /data/initial-password.txt"
  say 'Nächste Schritte:'
  if [[ $mode == proxy ]]; then
    say "  1. 127.0.0.1:$port unter $origin per HTTPS erreichbar machen, z. B. mit tailscale serve --bg $port oder Caddy (siehe server/README.md)."
    say "  2. In Shellherd (nur Entwicklungs-Build mit SHELLHERD_SYNC_LAB=1): Einstellungen → Selfhosted Sync einrichten (Entwicklung), Server-URL $origin/ eingeben, Gerät anmelden. Der Abgleich läuft im Entwicklungsstand nur unter Linux."
    say '  3. Danach die Einschreibung sperren:'
  else
    say "  1. In Shellherd (nur Entwicklungs-Build mit SHELLHERD_SYNC_LAB=1): Einstellungen → Selfhosted Sync einrichten (Entwicklung), Server-URL $origin/ eingeben (nicht localhost), Gerät anmelden. Der Abgleich läuft im Entwicklungsstand nur unter Linux."
    say '  2. Danach die Einschreibung sperren:'
  fi
  say "     $c stop server && $c run --rm -T server lock-enrollment && $c up -d"
  say "Update: den Installationsbefehl erneut ausführen. Logs: $c logs server"
}

main() {
  # First action: even early failures (bad arguments, missing tool, busy lock) must reach on_exit.
  trap on_exit EXIT
  parse_args "$@"
  resolve_mode # reads files only, so a missing mode fails before the first docker call
  check_environment
  acquire_lock
  work_dir=$(mktemp -d -t shellherd-server-install.XXXXXXXX </dev/null)
  resolve_image
  if ((origin_changed)); then
    say 'Die Origin ändert sich. Eingeschriebene Geräte sind an die alte Origin gebunden und müssen neu angemeldet werden.'
    say 'Neu anmelden: unlock-enrollment ausführen, bei gelöschter Passwortdatei mit rotate-password ein neues Serverpasswort setzen, Geräte neu einschreiben, danach wieder lock-enrollment (siehe server/README.md, „Einschreibung sperren“).'
  fi
  write_files
  setup_account
  start_server
  print_summary
}

main "$@"
exit
