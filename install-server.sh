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
HTTPS_HOST_RE='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$'
EMAIL_RE='^[A-Za-z0-9._%+-]{1,64}@[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?\.[a-z]{2,63}$'
# Index digest (multi-arch: amd64 and arm64) of the Docker Hub tag, resolved 2026-12-08 through the registry API.
CADDY_IMAGE='caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0'
FINGERPRINT_RE='^[0-9A-F]{2}(:[0-9A-F]{2}){31}$'
IMAGE_REF_RE='^[a-z0-9][a-z0-9._/-]{0,200}(:[A-Za-z0-9._-]{1,128})?(@sha256:[a-f0-9]{64})?$'
SERVER_IMAGE_LINE_RE='^ghcr\.io/pelmenipower/shellherd-server:v([0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4})@(sha256:[a-f0-9]{64})$'
CONF=shellherd-server.conf

arg_origin=''
arg_https=''
arg_tls=''
arg_email=''
arg_local=0
arg_port=''
arg_user=''
arg_dir=''
arg_version=''
arg_image=''
mode=''
origin=''
port=8787
setup_code=''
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
c_tls=''
c_email=''
https_host=''
tls=''
email=''
caddy_changed=0
fingerprint=''

fail() { printf 'Shellherd: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }

usage() {
  cat <<'EOF'
Shellherd-Server (Docker) installieren oder aktualisieren

  bash install-server.sh --https sync.example.org             HTTPS mit Caddy (Let's Encrypt bei DNS-Namen)
  bash install-server.sh --https 192.168.1.20                 HTTPS mit Caddy und internem Zertifikat
  bash install-server.sh --origin https://sync.example.home   Betrieb hinter HTTPS-Proxy oder tailscale serve
  bash install-server.sh --local                              Schnelltest nur auf diesem Rechner
  bash install-server.sh                                      Vorhandene Installation aktualisieren

Optionen:
  --https HOST      Caddy als zweiter Container, Ports 80 und 443 (HOST: DNS-Name oder IPv4, ohne Port)
  --tls acme|internal  Zertifikat im HTTPS-Modus (Standard: internal bei IP, Namen ohne Punkt, .local .lan .internal .home.arpa; sonst acme)
  --email ADRESSE   Kontakt für Let's Encrypt (nur mit --tls acme)
  --port N          Port auf 127.0.0.1 (Standard 8787, 1024–65535; nicht mit --https)
  --dir PFAD        Zielordner (Standard /opt/shellherd-server als root, sonst ~/shellherd-server)
  --version x.y.z   Bestimmtes Release statt des neuesten
  --image REF       Lokales Image ohne Download und Prüfung (nur für Tests)

Das Image wird gegen die signierten SHA256SUMS des Releases geprüft,
mit cosign zusätzlich seine Sigstore-Signatur.
Der Installer fragt nie nach einem Passwort. Beim ersten Lauf gibt er einen einmaligen Einrichtungscode aus.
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

valid_ipv4() { # four decimal octets 0..255 without leading zeros
  local octet
  [[ $1 =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || return 1
  for octet in ${1//./ }; do
    [[ $octet == 0 || $octet != 0* ]] || return 1
    ((10#$octet <= 255)) || return 1
  done
  return 0
}

valid_https_host() { # DNS name in lowercase or IPv4; no loopback, no localhost
  local h=$1
  ((${#h} <= 253)) || return 1
  [[ $h =~ $HTTPS_HOST_RE ]] || return 1
  if [[ $h =~ ^[0-9.]+$ ]]; then
    valid_ipv4 "$h" || return 1
    [[ $h != 127.* && $h != 0.0.0.0 ]] || return 1
  fi
  [[ $h != localhost && $h != *.localhost ]] || return 1
  return 0
}

default_tls() { # default_tls <host>: internal for IPs and local names, otherwise acme
  local h=$1
  if valid_ipv4 "$h" || [[ $h != *.* ]]; then printf internal; return 0; fi
  case "$h" in
    *.local|*.lan|*.internal|*.home.arpa) printf internal ;;
    *) printf acme ;;
  esac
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
      --origin|--https|--tls|--email|--port|--user|--dir|--version|--image)
        (($# >= 2)) || fail "Wert für $1 fehlt."
        take_once "$1"
        case "$1" in
          --origin)
            arg_origin=${2%/}
            valid_origin "$arg_origin" ||
              fail 'Ungültige Origin: nur https://host[:port] in Kleinbuchstaben, ohne Pfad und ohne :443.' ;;
          --https)
            arg_https=$2
            valid_https_host "$arg_https" ||
              fail '--https braucht einen Hostnamen in Kleinbuchstaben oder eine IPv4-Adresse, ohne Port und ohne Pfad.' ;;
          --tls)
            [[ $2 == acme || $2 == internal ]] || fail '--tls erlaubt nur acme oder internal.'
            arg_tls=$2 ;;
          --email)
            [[ $2 =~ $EMAIL_RE ]] || fail 'Ungültige E-Mail-Adresse.'
            arg_email=$2 ;;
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
  if [[ -n $arg_https ]]; then
    [[ -z $arg_origin && $arg_local == 0 && -z $arg_port ]] ||
      fail '--https kann nicht mit --origin, --local oder --port kombiniert werden.'
    [[ -n $arg_tls ]] && tls=$arg_tls || tls=$(default_tls "$arg_https")
    if [[ $tls == acme ]] && valid_ipv4 "$arg_https"; then
      fail "Let's Encrypt braucht einen DNS-Namen; für eine IP-Adresse --tls internal verwenden."
    fi
    [[ -z $arg_email || $tls == acme ]] || fail '--email gibt es nur mit Let'"'"'s Encrypt (--tls acme).'
  else
    [[ -z $arg_tls && -z $arg_email ]] || fail '--tls und --email gibt es nur zusammen mit --https.'
  fi
  if [[ $seen == *' --dir '* ]]; then
    dir=$arg_dir
  else
    if ((EUID == 0)); then dir=/opt/shellherd-server; else dir=${HOME:-}/shellherd-server; fi
    valid_dir "$dir" || fail 'Der Standardordner ist ungeeignet; bitte --dir angeben.'
  fi
  [[ ! -L $dir ]] || fail 'Der Zielordner darf kein symbolischer Link sein.'
}

corrupt() { fail "$CONF ist beschädigt; Installer mit --https, --origin oder --local neu ausführen."; }

read_conf() { # strict line parser; the file is never sourced
  local line key value
  seen=' '
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ -z $line || $line == '#'* ]]; then continue; fi
    [[ $line =~ ^(MODE|ORIGIN|PORT|ACCOUNT|IMAGE|VERSION|TLS|EMAIL)=(.*)$ ]] || corrupt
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
      TLS) c_tls=$value ;;
      EMAIL) c_email=$value ;;
    esac
  done <"$dir/$CONF"
  for key in MODE ORIGIN PORT IMAGE VERSION; do
    [[ $seen == *" $key "* ]] || corrupt
  done
  [[ $c_mode == local || $c_mode == proxy || $c_mode == https ]] || corrupt
  valid_port "$c_port" || corrupt
  if [[ $c_mode == local ]]; then
    [[ $c_origin == "http://127.0.0.1:$c_port" ]] || corrupt
  elif [[ $c_mode == https ]]; then
    # Older state files have no TLS key; it is required exactly for MODE=https. The host is derived from ORIGIN.
    [[ $c_origin == https://* ]] && valid_https_host "${c_origin#https://}" || corrupt
    [[ $seen == *' TLS '* && ($c_tls == acme || $c_tls == internal) ]] || corrupt
    if [[ $seen == *' EMAIL '* ]]; then
      [[ $c_tls == acme ]] || corrupt
      [[ -z $c_email || $c_email =~ $EMAIL_RE ]] || corrupt
    fi
    if [[ $c_tls == acme ]]; then ! valid_ipv4 "${c_origin#https://}" || corrupt; fi
  else
    valid_origin "$c_origin" || corrupt
  fi
  if [[ $c_mode != https ]]; then
    [[ $seen != *' TLS '* && $seen != *' EMAIL '* ]] || corrupt
  fi
  # ACCOUNT is optional: state files of single-account installations still carry it, new ones do not.
  [[ $seen != *' ACCOUNT '* || $c_account =~ $USER_RE ]] || corrupt
  [[ $c_image =~ $IMAGE_REF_RE ]] || corrupt
  [[ $c_version =~ $VERSION_RE || $c_version == local ]] || corrupt
}

resolve_mode() {
  if [[ -f $dir/$CONF ]]; then
    have_conf=1
    read_conf
    stored_origin=$c_origin
  fi
  if [[ -z $arg_origin && -z $arg_https && $arg_local == 0 && $have_conf == 0 ]]; then
    fail 'Beim ersten Lauf --https, --origin oder --local angeben.'
  fi
  if [[ $have_conf == 0 && -e $dir/compose.yaml ]]; then
    fail "$dir enthält eine fremde compose.yaml; anderen Ordner mit --dir wählen."
  fi
  if [[ -n $arg_https ]]; then
    mode=https
    https_host=$arg_https
    origin=https://$https_host
    # Same host without --tls keeps the stored certificate mode; an explicit or new choice wins.
    if [[ -z $arg_tls && $have_conf == 1 && $c_mode == https && $c_origin == "$origin" ]]; then tls=$c_tls; fi
  elif [[ -n $arg_origin ]]; then
    mode=proxy
    origin=$arg_origin
  elif ((arg_local)); then
    mode=local
  else
    mode=$c_mode
    origin=$c_origin
    if [[ $mode == https ]]; then
      https_host=${origin#https://}
      tls=$c_tls
    fi
  fi
  if [[ $mode == https ]]; then
    # Reached without --https (stored mode) with --port: the HTTPS mode publishes no host port.
    [[ -z $arg_port ]] || fail '--https kann nicht mit --origin, --local oder --port kombiniert werden.'
    port=8787
    if [[ $tls == acme ]]; then
      if [[ -n $arg_email ]]; then email=$arg_email
      elif ((have_conf)) && [[ $c_mode == https && $c_tls == acme ]]; then email=$c_email; fi
    fi
  elif [[ -n $arg_port ]]; then
    port=$arg_port
  elif ((have_conf)); then
    port=$c_port
  fi
  if [[ $mode == local ]]; then origin=http://127.0.0.1:$port; fi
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
    # Root must not use a world-writable directory (/tmp, /run/lock): another user could pre-create and hold the lock.
    lock_dir=/run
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
  if [[ $mode == https ]]; then
    docker pull "$CADDY_IMAGE" </dev/null >/dev/null || fail "Das Caddy-Image konnte nicht geladen werden: $CADDY_IMAGE"
  fi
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

write_compose_https() { # prints compose.yaml of the HTTPS mode; host, image and tls mode are validated
  local host=$https_host
  cat <<EOF2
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
      SHELLHERD_SERVER_ORIGIN: "https://$host"
      # Minimum client version (x.y.z); the value comes from a .env file next to this file, which the installer never touches.
      SHELLHERD_SERVER_MIN_CLIENT: \${SHELLHERD_SERVER_MIN_CLIENT:-}
      # Only the Caddy container (fixed address below) may set X-Forwarded-For.
      SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.2"
    # No published port: Caddy reaches server:8787 inside the project network.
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
    networks:
      default:
        ipv4_address: 172.31.87.3
  caddy:
    image: $CADDY_IMAGE
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    cap_add: [NET_BIND_SERVICE]
    security_opt:
      - no-new-privileges:true
    pids_limit: 128
    mem_limit: 256m
    cpus: 1.0
    ports:
EOF2
  if [[ $tls == acme ]]; then
    cat <<'EOF2'
      - "80:80"
EOF2
  fi
  cat <<'EOF2'
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 10s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
    networks:
      default:
        ipv4_address: 172.31.87.2
networks:
  default:
    ipam:
      config:
        - subnet: 172.31.87.0/24
          gateway: 172.31.87.1
volumes:
  server-data:
  caddy-data:
  caddy-config:
EOF2
}

write_caddyfile() { # prints the Caddyfile; the tabs are part of the format
  cat <<'EOF2'
# Generated by install-server.sh. Re-run the installer instead of editing this file.
{
	admin off
	skip_install_trust
EOF2
  if [[ $tls == acme && -n $email ]]; then printf '\temail %s\n' "$email"; fi
  # Clients send no SNI for an IP address; without default_sni Caddy finds no certificate for the handshake.
  if [[ $tls == internal ]]; then printf '\tdefault_sni %s\n' "$https_host"; fi
  cat <<'EOF2'
	servers {
		protocols h1 h2
		timeouts {
			read_header 5s
			read_body 10s
			write 30s
			idle 60s
		}
	}
}

EOF2
  printf '%s {\n' "$https_host"
  if [[ $tls == internal ]]; then
    cat <<'EOF2'
	tls {
		issuer internal {
			lifetime 26280h
			sign_with_root
		}
	}
EOF2
  fi
  cat <<'EOF2'
	request_body {
		max_size 1MiB
	}
	@api path /v1/*
	handle @api {
		reverse_proxy server:8787 {
			transport http {
				dial_timeout 2s
				response_header_timeout 20s
			}
		}
	}
	handle {
		respond 404
	}
	header -Server
}
EOF2
}

write_compose() { # prints compose.yaml; only already validated values are substituted
  if [[ $mode == https ]]; then write_compose_https; return; fi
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
      # Minimum client version (x.y.z); the value comes from a .env file next to this file, which the installer never touches.
      SHELLHERD_SERVER_MIN_CLIENT: \${SHELLHERD_SERVER_MIN_CLIENT:-}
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
  printf 'IMAGE=%s\n' "$image"
  printf 'VERSION=%s\n' "$version"
  if [[ $mode == https ]]; then
    printf 'TLS=%s\n' "$tls"
    if [[ $tls == acme ]]; then printf 'EMAIL=%s\n' "$email"; fi
  fi
}

store() { # store <file name> <writer function>: atomic tmp + mv
  tmp_file=$(mktemp "$dir/.$1.XXXXXX" </dev/null) || fail "In $dir kann nicht geschrieben werden."
  "$2" >"$tmp_file"
  chmod 644 "$tmp_file"
  mv -f -- "$tmp_file" "$dir/$1"
  tmp_file=''
}

write_files() {
  local previous=''
  if [[ ! -d $dir ]]; then
    mkdir -p -- "$dir" || fail "Der Zielordner konnte nicht angelegt werden: $dir"
    chmod 755 "$dir"
  fi
  if [[ $mode == https && -f $dir/Caddyfile ]]; then previous=$(<"$dir/Caddyfile"); fi
  store compose.yaml write_compose
  if [[ $mode == https ]]; then
    # A bind-mounted file is replaced by rename: a running Caddy only sees the new content after a restart.
    if [[ -f $dir/Caddyfile && $previous != "$(write_caddyfile)" ]]; then caddy_changed=1; fi
    store Caddyfile write_caddyfile
  fi
  store "$CONF" write_conf
}

setup_account() {
  local compose=(docker compose -f "$dir/compose.yaml") out
  # Creates network, volume and container without starting: network or daemon problems surface here, not as a failed test.
  "${compose[@]}" up --no-start --remove-orphans </dev/null || up_failed
  if [[ $mode == https ]]; then
    # A run container inherits the fixed address of the server: only the server must release it first (Caddy keeps serving).
    "${compose[@]}" stop server </dev/null || true
  fi
  if "${compose[@]}" run --rm -T --entrypoint test server -f /data/server.json </dev/null; then
    say 'Konfiguration vorhanden, init übersprungen.'
    if [[ -n $c_account ]]; then
      say "Das bestehende Konto „$c_account“ wird beim Start zum Admin; Daten und Geräte bleiben erhalten."
    fi
  else
    # The code goes to no file and to no argv; it is only parsed from the output and printed at the end.
    out=$("${compose[@]}" run --rm -T server init --setup </dev/null) || fail 'Die Einrichtung des Servers ist fehlgeschlagen.'
    setup_code=$(printf '%s\n' "$out" | tr -d '\r' | grep -E '^[0-9a-f]{4}(-[0-9a-f]{4}){7}$' | tail -n 1) || true
    [[ -n $setup_code ]] || fail 'Die Einrichtung des Servers ist fehlgeschlagen.'
  fi
}

up_failed() {
  if [[ $mode == https ]]; then
    fail 'docker compose up ist fehlgeschlagen (Port 80 oder 443 belegt? Der HTTPS-Modus braucht zusätzlich das Netz 172.31.87.0/24).'
  fi
  fail "docker compose up ist fehlgeschlagen (Port 127.0.0.1:$port belegt? Im Proxy-Modus wird zusätzlich das Netz 172.31.87.0/24 gebraucht)."
}

wait_healthy() { # the server container reports healthy (Dockerfile HEALTHCHECK, first result after about 30 s)
  local compose=(docker compose -f "$dir/compose.yaml") cid status attempt
  for ((attempt = 0; attempt < 90; attempt++)); do
    cid=$("${compose[@]}" ps -q server </dev/null 2>/dev/null) || cid=''
    if [[ -n $cid ]]; then
      status=$(docker inspect --format '{{.State.Health.Status}}' "$cid" </dev/null 2>/dev/null) || status=''
      [[ $status != healthy ]] || return 0
    fi
    sleep 1 </dev/null
  done
  "${compose[@]}" logs --tail 40 server </dev/null || true
  fail 'Der Server meldet sich nicht als gesund (docker compose ps).'
}

probe_https() { # readiness probe through the local Caddy; --insecure only for the internal certificate and only here
  local compose=(docker compose -f "$dir/compose.yaml") body attempt attempts curl_args
  curl_args=(--fail --silent --show-error --max-time 5 --proto '=https' --resolve "$https_host:443:127.0.0.1")
  attempts=120
  if [[ $tls == internal ]]; then curl_args+=(--insecure); attempts=30; fi
  for ((attempt = 0; attempt < attempts; attempt++)); do
    body=$(curl "${curl_args[@]}" "https://$https_host/v1/info" </dev/null 2>/dev/null) || body=''
    if [[ $body == *'"rendezvous":true'* && $body == *"\"origin\":\"https://$https_host\""* ]]; then return 0; fi
    sleep 1 </dev/null
  done
  "${compose[@]}" logs --tail 40 caddy </dev/null || true
  fail 'HTTPS antwortet nicht. Prüfe: zeigt der DNS-Name auf diesen Rechner, sind Port 80 und 443 von außen erreichbar, lässt die Firewall sie durch?'
}

read_fingerprint() { # internal mode: fingerprint of the certificate Caddy actually serves, computed by Node in the server container
  local compose=(docker compose -f "$dir/compose.yaml")
  # exec instead of run: a run container would inherit the fixed address of the running server.
  fingerprint=$("${compose[@]}" exec -T caddy cat "/data/caddy/certificates/local/$https_host/$https_host.crt" </dev/null |
    "${compose[@]}" exec -T server node -e \
    'let d="";process.stdin.setEncoding("utf8").on("data",c=>d+=c).on("end",()=>{const x=new (require("node:crypto").X509Certificate)(d);const h=(Date.parse(x.validTo)-Date.parse(x.validFrom))/3600000;console.log(h>=26000?x.fingerprint256:"short")})') ||
    fingerprint=''
  if [[ $fingerprint == short ]]; then
    fail "Das interne Zertifikat hat eine zu kurze Laufzeit; bitte einen DNS-Namen mit Let's Encrypt nutzen."
  fi
  [[ $fingerprint =~ $FINGERPRINT_RE ]] || fail 'Der Fingerabdruck des Zertifikats konnte nicht gelesen werden.'
}

start_server() {
  local compose=(docker compose -f "$dir/compose.yaml") body attempt ok=0
  "${compose[@]}" up -d --remove-orphans </dev/null || up_failed
  if [[ $mode == https ]]; then
    if ((caddy_changed)); then "${compose[@]}" restart caddy </dev/null || up_failed; fi
    wait_healthy
    probe_https
    if [[ $tls == internal ]]; then read_fingerprint; fi
    return 0
  fi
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
  local c="docker compose -f $dir/compose.yaml" ufw n=1
  case "$mode" in
    https)
      if [[ $tls == acme ]]; then
        say "Shellherd-Server läuft: $origin (Ordner $dir, Caddy auf Port 80 und 443)"
      else
        say "Shellherd-Server läuft: $origin (Ordner $dir, Caddy auf Port 443)"
      fi ;;
    proxy) say "Shellherd-Server läuft: $origin (Ordner $dir, Port 127.0.0.1:$port)" ;;
    *) say "Shellherd-Server läuft: $origin (Ordner $dir, nur auf diesem Rechner)" ;;
  esac
  say 'Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.'
  if [[ $mode == https ]]; then
    if [[ $tls == acme ]]; then
      say "Zertifikat: Let's Encrypt, automatisch erneuert."
      say 'Firewall: eingehend TCP 80 und 443 öffnen (80 nur für die Zertifikatsausstellung), z. B.'
      ufw='sudo ufw allow 80/tcp && sudo ufw allow 443/tcp'
    else
      say "Zertifikat: intern, Fingerabdruck SHA-256: $fingerprint"
      say '  Shellherd zeigt diesen Fingerabdruck beim ersten Verbinden. Bestätige ihn nur, wenn er genau übereinstimmt.'
      say 'Firewall: eingehend TCP 443 öffnen, z. B.'
      ufw='sudo ufw allow 443/tcp'
    fi
    say "  $ufw        (Details: server/README.md, Abschnitt „Firewall und Netz“)"
  fi
  if [[ -n $setup_code ]]; then
    say "Einrichtungscode (24 Stunden gültig, genau einmal): $setup_code"
    say 'Nächste Schritte:'
    if [[ $mode == proxy ]]; then
      say "  $n. 127.0.0.1:$port unter $origin per HTTPS erreichbar machen, z. B. mit tailscale serve --bg $port oder Caddy (siehe server/README.md)."
      n=$((n + 1))
    fi
    say "  $n. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten."
    n=$((n + 1))
    if [[ $mode == local ]]; then
      say "  $n. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL $origin/ eingeben (nicht localhost), „Neuen Zugang anlegen“ wählen und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren."
    else
      say "  $n. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL $origin/ eingeben, „Neuen Zugang anlegen“ wählen und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren."
    fi
    n=$((n + 1))
    say "  $n. Kollegen einladen: Einstellungen → Team → „Einladungslink erzeugen“. Jede Person legt damit ihren eigenen Zugang an."
    say 'Neuer Einrichtungscode, falls abgelaufen:'
  else
    say 'Zugänge verwaltest du in Shellherd: Einstellungen → Team.'
    say 'Neuer Einrichtungscode (z. B. für den ersten Admin-Zugang):'
  fi
  say "  $c stop server && $c run --rm -T server setup-code && $c up -d"
  if [[ $mode == https ]]; then
    say "Update: den Installationsbefehl erneut ausführen. Logs: $c logs server caddy"
  else
    say "Update: den Installationsbefehl erneut ausführen. Logs: $c logs server"
  fi
}

main() {
  # First action: even early failures (bad arguments, missing tool, busy lock) must reach on_exit.
  trap on_exit EXIT
  parse_args "$@"
  if [[ -n $arg_user ]]; then
    say '--user wird nicht mehr gebraucht und ignoriert: Zugänge legst du in Shellherd an (Einrichtungscode).'
  fi
  resolve_mode # reads files only, so a missing mode fails before the first docker call
  check_environment
  acquire_lock
  work_dir=$(mktemp -d -t shellherd-server-install.XXXXXXXX </dev/null)
  resolve_image
  if ((origin_changed)); then
    say 'Die Origin ändert sich. Eingeschriebene Geräte sind an die alte Origin gebunden und müssen neu angemeldet werden.'
    say 'Neu anmelden: Jeder Zugang meldet seine Geräte mit Benutzername und Passwort neu an (bei gesperrter Einschreibung vorher unlock-enrollment, danach wieder lock-enrollment). Vergessene Passwörter setzt rotate-password <benutzer> bei gestopptem Server neu (siehe server/README.md, „Einschreibung sperren“).'
  fi
  if ((have_conf)) && [[ $mode != "$c_mode" && -f $dir/compose.yaml ]]; then
    # The old file still describes the old containers; without -v the data volumes stay.
    say 'Der Betriebsmodus ändert sich; die bisherigen Container werden ersetzt (Daten bleiben erhalten).'
    docker compose -f "$dir/compose.yaml" down --remove-orphans </dev/null ||
      fail 'Die bisherigen Container konnten nicht entfernt werden.'
  fi
  write_files
  setup_account
  start_server
  print_summary
}

main "$@"
exit
