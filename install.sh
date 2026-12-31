#!/bin/sh
# Installs Vocator with Docker Compose in the folder you are in, which has to be empty:
#
#   curl -fsSL https://raw.githubusercontent.com/bastolen/vocator/production/install.sh | sh
#
# It asks a few questions, and Enter takes the default. Then it writes compose.yaml, .env and the lines for
# your crontab. It never replaces a file and starts nothing: at the end it says which commands do that.
#
# Every answer can also be given ahead, in the variables of docs/src/content/docs/install/quick-start.md. With
# VOCATOR_ASK=no it asks nothing, and takes the default for the others.
#
# The `production` branch, which follows the releases, serves this file. Everything happens in `main`, on the
# last line, so half a download does nothing.
set -eu

# The same in every language.
LC_ALL=C
export LC_ALL

# Release Please keeps this at the version of the release.
RELEASE=0.2.0 # x-release-please-version

DOCS=https://docs.vocator.app/install

fail() {
  printf '\n%s\n' "$1" >&2
  exit 1
}

# With `curl … | sh` this file comes in on the standard input, so the questions go to the terminal itself.
can_ask() {
  [ "${VOCATOR_ASK:-yes}" != no ] && (: < /dev/tty) 2> /dev/null
}

# ask <variable> <question> <default> <check>
# Puts the answer in `answer`. The check says in `problem` what is wrong with it, and can change it. A wrong
# answer from a variable stops the script, and someone at the terminal can try again.
ask() {
  eval "answer=\${$1:-}"
  if [ -n "$answer" ]; then
    "$4" || fail "$1: $problem"
    return 0
  fi
  if ! can_ask; then
    answer=$3
    "$4" || fail "$1: $problem"
    return 0
  fi
  while :; do
    if [ -n "$3" ]; then
      printf '\n%s [%s]: ' "$2" "$3" > /dev/tty
    else
      printf '\n%s: ' "$2" > /dev/tty
    fi
    read -r answer < /dev/tty || fail 'Stopped. Nothing is written.'
    answer=${answer:-$3}
    if "$4"; then
      return 0
    fi
    printf '%s\n' "$problem" > /dev/tty
  done
}

# The same for a password, without showing it.
ask_secret() {
  if can_ask; then
    stty -echo < /dev/tty
    trap 'stty echo < /dev/tty' EXIT
    trap 'exit 1' INT TERM
    ask "$1" "$2" '' "$3"
    stty echo < /dev/tty
    trap - EXIT INT TERM
    printf '\n' > /dev/tty
  else
    ask "$1" "$2" '' "$3"
  fi
}

lower() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]'
}

is_filled() {
  problem='This cannot be empty.'
  [ -n "$answer" ] || return 1
  problem="This cannot have a ' in it."
  case $answer in *\'*) return 1 ;; esac
}

is_yes_or_no() {
  problem='Answer yes or no.'
  answer=$(lower "$answer")
  case $answer in
    y | yes) answer=yes ;;
    n | no) answer=no ;;
    *) return 1 ;;
  esac
}

is_port_number() {
  case $answer in '' | *[!0-9]* | 0* | ??????*) return 1 ;; esac
  [ "$answer" -le 65535 ]
}

# Whether a program on this computer listens at a port.
is_used() {
  if [ -n "$(docker ps --quiet --filter "publish=$1")" ]; then
    return 0
  fi
  if command -v ss > /dev/null 2>&1; then
    ss -ltn | awk '{ print $4 }' | grep -q ":$1\$"
  elif command -v netstat > /dev/null 2>&1; then
    netstat -an | grep LISTEN | awk '{ print $4 }' | grep -q "[.:]$1\$"
  else
    return 1
  fi
}

is_free_port() {
  problem='A port is a number from 1 to 65535.'
  is_port_number || return 1
  problem="Another program uses port $answer already."
  ! is_used "$answer"
}

is_host() {
  case $1 in '' | .* | *. | *..* | -* | *- | *.-* | *-.* | *[!a-z0-9.-]*) return 1 ;; esac
}

is_address() {
  answer=$(lower "$answer")
  answer=${answer%/}
  problem="Use an address with https, such as https://vocator.example.com, or http://localhost:$port to try it on this computer."
  case $answer in
    "http://localhost:$port" | "http://127.0.0.1:$port") return 0 ;;
    https://*) ;;
    *) return 1 ;;
  esac
  host=${answer#https://}
  case $host in
    */*)
      problem='Vocator needs an address without anything behind the domain, such as https://vocator.example.com.'
      return 1
      ;;
    *:*)
      (answer=${host##*:} && is_port_number) || return 1
      host=${host%:*}
      ;;
  esac
  is_host "$host"
}

is_database() {
  problem='Choose 1 or 2.'
  case $answer in
    1 | docker) answer=docker ;;
    2 | own) answer=own ;;
    *) return 1 ;;
  esac
}

# Sets `database_host` too.
is_database_address() {
  problem='This has to look like postgres://name:password@host:5432/database. Write other characters in a password as %, such as %40 for @.'
  case $answer in
    postgres://*@*/?* | postgresql://*@*/?*) ;;
    *) return 1 ;;
  esac
  case $answer in *[!][A-Za-z0-9._~:/?@!\$\&*+,\;=%-]*) return 1 ;; esac
  database_host=${answer#*://}
  database_host=${database_host%%/*}
  database_host=${database_host##*@}
  case $database_host in
    \[*\]*) database_host="${database_host%%\]*}]" ;;
    *) database_host=${database_host%%:*} ;;
  esac
  [ -n "$database_host" ]
}

is_storage() {
  problem='Choose 1 or 2.'
  case $answer in
    1 | volumes) answer=volumes ;;
    2 | folders) answer=folders ;;
    *) return 1 ;;
  esac
}

is_email_service() {
  problem='Choose a number from 1 to 4.'
  case $answer in
    1 | later | no) answer=later ;;
    2 | smtp) answer=smtp ;;
    3 | ses) answer=ses ;;
    4 | mailjet) answer=mailjet ;;
    *) return 1 ;;
  esac
}

is_mail_server() {
  problem='This is not the name of a server, such as smtp.example.com.'
  answer=$(lower "$answer")
  is_host "$answer"
}

is_mail_port() {
  problem='A port is a number from 1 to 65535.'
  is_port_number
}

is_sender() {
  is_filled || return 1
  problem="Write an email address, such as vocator@example.com, or with a name: Vocator <vocator@example.com>."
  case $answer in
    *'<'?*@?*.?*'>') ;;
    *'<'* | *'>'* | *' '*) return 1 ;;
    ?*@?*.?*) answer="Vocator <$answer>" ;;
    *) return 1 ;;
  esac
}

is_optional() {
  :
}

# Vocator checks the keys in the same way when it starts, in ses.ts and mailjet.ts.
matches() {
  problem='This does not look right. Copy it again from your mail service.'
  printf '%s\n' "$answer" | grep -Eq "^$1\$"
}

is_ses_region() {
  matches '[a-z]{2,4}(-[a-z]+){1,3}-[0-9]{1,2}'
}

is_ses_key() {
  matches '[A-Z0-9]{16,128}'
}

is_ses_secret() {
  is_filled && matches '[^[:space:]]{16,200}'
}

is_mailjet_key() {
  matches '[A-Za-z0-9_]{16,100}'
}

is_times_per_hour() {
  problem='Choose a number that divides an hour evenly: 1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30 or 60.'
  case $answer in 1 | 2 | 3 | 4 | 5 | 6 | 10 | 12 | 15 | 20 | 30 | 60) ;; *) return 1 ;; esac
}

# Writes every character that means something in an address as %, for a name and password in it.
encode() {
  printf '%s' "$1" | od -An -v -tx1 | tr -d '\n' | tr -s ' ' '\n' | while read -r byte; do
    case $byte in
      '') ;;
      2d | 2e | 5f | 7e | 3[0-9] | 4[1-9a-f] | 5[0-9a] | 6[1-9a-f] | 7[0-9a])
        printf "\\$(printf '%03o' "0x$byte")"
        ;;
      *) printf '%%%s' "$byte" ;;
    esac
  done
}

random() {
  od -An -v -tx1 -N32 /dev/urandom | tr -d ' \n'
}

check_tools() {
  command -v docker > /dev/null 2>&1 ||
    fail 'Docker is not installed. See https://docs.docker.com/engine/install/'
  docker compose version > /dev/null 2>&1 ||
    fail 'Docker Compose is not installed. See https://docs.docker.com/compose/install/'
  docker info > /dev/null 2>&1 ||
    fail 'Docker does not run, or you may not use it. See https://docs.docker.com/engine/install/linux-postinstall/'
  if [ "$version" = 0.0.0 ]; then
    fail 'This is not the install script of a release. Use the one from https://docs.vocator.app/install/quick-start/'
  fi
}

# Sets `project`, the name of this installation in Docker. That comes from the folder, so several of them can
# run next to each other.
check_folder() {
  if [ -n "$(find . -prune -perm -0002)" ]; then
    fail 'Everyone on this computer can change this folder. Use one of your own.'
  fi
  for file in compose.yaml compose.yml docker-compose.yaml docker-compose.yml .env crontab.txt data; do
    if [ -e "$file" ] || [ -L "$file" ]; then
      fail "There is already something named $file here. Use an empty folder, or see $DOCS/upgrade/ to update."
    fi
  done
  folder=$(pwd)
  # Both mean something else in a crontab.
  case $folder in *\'* | *%*) fail "Use a folder without ' or % in its name or in the ones around it." ;; esac
  project=$(lower "$(basename "$folder")" | tr -cd 'a-z0-9_-' | sed 's/^[-_]*//')
  [ -n "$project" ] || fail 'Use a folder with letters or numbers in its name.'
  taken=$(
    docker ps --all --quiet --filter "label=com.docker.compose.project=$project"
    docker volume ls --quiet --filter "label=com.docker.compose.project=$project"
  )
  if [ -n "$taken" ]; then
    fail "Docker already has something named $project, which could be another Vocator. Use a folder with another name."
  fi
}

ask_questions() {
  ask VOCATOR_PORT 'Which port on this server?' 4000 is_free_port
  port=$answer
  ask VOCATOR_URL 'At which address do people open Vocator?' "http://localhost:$port" is_address
  url=$answer

  ask VOCATOR_DATABASE 'Which PostgreSQL?
  1. A new one in Docker, only for Vocator
  2. Your own, outside Docker
Choose' 1 is_database
  database=$answer
  if [ "$database" = own ]; then
    ask VOCATOR_DATABASE_URL 'It needs PostgreSQL 18, and a database that is there already.
What is its address, such as postgres://name:password@localhost:5432/vocator?' '' is_database_address
    database_url=$answer
    find_database
  fi

  ask VOCATOR_STORAGE 'Where does the data go?
  1. In Docker volumes
  2. In folders, in data in this folder
Choose' 1 is_storage
  storage=$answer

  ask_email

  ask VOCATOR_CRONTAB 'Make the lines for your crontab? Vocator needs them to send emails and update segments.' yes is_yes_or_no
  crontab=$answer
  if [ "$crontab" = yes ]; then
    ask VOCATOR_TIMES_PER_HOUR 'How many times per hour should those commands run?' 12 is_times_per_hour
    times=$answer
  fi
}

# In a container, localhost is the container itself. On Linux, Vocator then uses the network of the server, so
# your PostgreSQL can stay closed for everyone else. Docker Desktop has a name for your computer.
find_database() {
  host_network=no
  case $database_host in
    localhost | 127.* | '[::1]') ;;
    *) return 0 ;;
  esac
  case $(docker info --format '{{.OperatingSystem}}') in
    'Docker Desktop'*)
      rest=${database_url#*@"$database_host"}
      database_url="${database_url%@"$database_host$rest"}@host.docker.internal$rest"
      ;;
    *) host_network=yes ;;
  esac
}

# Sets `email_settings`, the lines for .env.
ask_email() {
  email_settings=
  ask VOCATOR_EMAIL 'Set up email now?
  1. No, later in Vocator
  2. My own mail server
  3. Amazon SES
  4. Mailjet
Choose' 1 is_email_service
  case $answer in
    later) return 0 ;;
    smtp)
      ask VOCATOR_SMTP_HOST 'The mail server, such as smtp.example.com' '' is_mail_server
      mail_host=$answer
      ask VOCATOR_SMTP_PORT 'Its port' 587 is_mail_port
      mail_port=$answer
      ask VOCATOR_SMTP_USER 'Your name there. Leave it empty when it needs none' '' is_optional
      mail_login=
      if [ -n "$answer" ]; then
        mail_login=$(encode "$answer")
        ask_secret VOCATOR_SMTP_PASSWORD 'The password (you do not see it)' is_optional
        mail_login="$mail_login:$(encode "$answer")@"
      fi
      # Port 465 is encrypted from the start.
      scheme=smtp
      [ "$mail_port" != 465 ] || scheme=smtps
      email_settings="SMTP_URL='$scheme://$mail_login$mail_host:$mail_port'"
      ;;
    ses)
      ask VOCATOR_SES_REGION 'The region of Amazon SES' eu-central-1 is_ses_region
      email_settings="SES_REGION='$answer'"
      ask VOCATOR_SES_ACCESS_KEY_ID 'The ID of the access key' '' is_ses_key
      email_settings="$email_settings
SES_ACCESS_KEY_ID='$answer'"
      ask_secret VOCATOR_SES_SECRET_ACCESS_KEY 'The secret of that key (you do not see it)' is_ses_secret
      email_settings="$email_settings
SES_SECRET_ACCESS_KEY='$answer'"
      ;;
    mailjet)
      ask VOCATOR_MAILJET_API_KEY 'The API key of Mailjet' '' is_mailjet_key
      email_settings="MAILJET_API_KEY='$answer'"
      ask_secret VOCATOR_MAILJET_SECRET_KEY 'The secret key (you do not see it)' is_mailjet_key
      email_settings="$email_settings
MAILJET_SECRET_KEY='$answer'"
      ;;
  esac
  ask VOCATOR_MAIL_FROM 'The sender of the emails, such as Vocator <vocator@example.com>' '' is_sender
  email_settings="$email_settings
MAIL_FROM='$answer'"
}

write_compose() {
  [ "$storage" = folders ] && from=./data/ || from=
  cat << END
# Vocator, as its install script made it. Your settings are in .env. After a change in there, run:
# docker compose up --detach
name: '$project'

services:
  app:
    image: $image:\${VOCATOR_VERSION}
    restart: unless-stopped
END
  if [ -n "$user" ]; then
    printf '    # You, so Vocator can write in the folders that you own.\n    user: %s\n' "'$user'"
  fi
  if [ "$database" = docker ]; then
    printf '    depends_on:\n      db:\n        condition: service_healthy\n'
  fi
  cat << 'END'
    # Every setting in .env goes to Vocator. The ones below belong to this setup, so they always win.
    env_file: .env
    environment:
END
  if [ "$database" = docker ]; then
    printf '      DATABASE_URL: postgres://vocator:${DATABASE_PASSWORD}@db:5432/vocator\n'
  fi
  if [ "$host_network" = yes ]; then
    printf '      HOST: 127.0.0.1\n      PORT: ${PORT}\n'
  else
    printf '      HOST: 0.0.0.0\n      PORT: 4000\n'
  fi
  cat << 'END'
      PLUGINS_DIR: /plugins
      FILES_DIR: /files
    # Vocator can only write to its plugins, its files and to /tmp, which is in memory, and gets no rights that it
    # does not need.
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
END
  if [ "$host_network" = yes ]; then
    cat << 'END'
    # The network of the server, to reach the PostgreSQL that runs there. Only this server can open Vocator, so
    # put a web server with https in front of it.
    network_mode: host
END
  else
    cat << 'END'
    # Only this server can open Vocator, so put a web server with https in front of it.
    ports: ['127.0.0.1:${PORT}:4000']
END
  fi
  printf '    volumes:\n      - %splugins:/plugins\n      - %sfiles:/files\n' "$from" "$from"
  if [ "$database" = docker ]; then
    cat << END

  db:
    image: postgres:18
    restart: unless-stopped
    environment:
      POSTGRES_USER: vocator
      POSTGRES_PASSWORD: \${DATABASE_PASSWORD}
    volumes:
      - ${from}database:/var/lib/postgresql
    healthcheck:
      test: pg_isready -U vocator
      interval: 2s
      retries: 30
END
  fi
  if [ "$storage" = volumes ]; then
    printf '\nvolumes:\n  plugins:\n  files:\n'
    [ "$database" != docker ] || printf '  database:\n'
  fi
}

write_env() {
  cat << END
# The settings of this Vocator. After a change, run: docker compose up --detach
# Put single quotes around a value with a \$, # or space in it.
# Keep this file to yourself, and apart from copies of the database.

# See $DOCS/upgrade/ before you change this.
VOCATOR_VERSION=$version

# The address people open Vocator at, and its port on this server.
PUBLIC_URL=$url
PORT=$port

# Signs the login cookies. See $DOCS/settings/#a-new-secret before you change it.
SECRET=$(random)

END
  if [ "$database" = docker ]; then
    cat << END
# The password of the database. PostgreSQL uses it when it starts for the first time, so a change here is not
# enough.
DATABASE_PASSWORD=$(random)

END
  else
    printf "# Your own PostgreSQL.\nDATABASE_URL='%s'\n\n" "$database_url"
  fi
  if [ -n "$email_settings" ]; then
    printf '# How Vocator sends email.\n%s\n\n' "$email_settings"
  fi
  cat << 'END'
# What sends invitations and links for forgotten passwords, and the sender of those emails.
# Administrators can also set this in Vocator, under Settings, Email, but what is here always wins.
# Without any, they pass the links on themselves. Choose one service, with all of its lines.
#MAIL_FROM='Vocator <vocator@example.com>'

# A mail server. The connection has to be encrypted, except to one on this computer: smtps:// is
# encrypted from the start, and smtp:// before anything is sent.
#SMTP_URL='smtp://name:password@smtp.example.com:587'

# Or Amazon SES, with a key that may only send email.
#SES_REGION='eu-central-1'
#SES_ACCESS_KEY_ID='AKIA…'
#SES_SECRET_ACCESS_KEY='the-secret-of-this-key'

# Or Mailjet.
#MAILJET_API_KEY='the-api-key'
#MAILJET_SECRET_KEY='the-secret-key'

# With a mail server: the name of its DKIM record, for the domain check. Without it: the one that
# administrators fill in under Settings, Email.
#MAIL_DKIM_RECORD=mail._domainkey.example.com

# With a mail server: where emails come back that cannot arrive, and how Vocator reads that mailbox.
# Set both. Without them: what administrators fill in under Settings, Email.
#MAIL_BOUNCE_ADDRESS=bounces@example.com
#MAIL_BOUNCE_MAILBOX='imaps://bounces%40example.com:password@imap.example.com'

# The most emails per second to contacts, from 1 to 1000. Without it: what administrators choose under
# Settings, Email, or 10.
#MAIL_PER_SECOND=10

# The most marketing emails that someone gets in a number of days. Broadcasts leave out who got that many.
# Set both, or 0 emails for no limit. Without them: what administrators choose under Settings, Email, or no limit.
#MAIL_LIMIT_EMAILS=2
#MAIL_LIMIT_DAYS=7

# How opens of emails to contacts count: person, totals or off. And whether new emails follow clicks: on
# or off. Without them: what administrators choose under Settings, Email, or totals and on.
#MAIL_OPENS=totals
#MAIL_CLICKS=on

# Test mode: on or off. Only the addresses in the list get email, and nothing goes to other systems unless
# TEST_MODE_SEND_DATA is on. An address, a domain, or *.example.com for its subdomains, with a comma between
# them. Without TEST_MODE: what administrators choose under Settings, Email.
#TEST_MODE=on
#TEST_MODE_ADDRESSES='ada@example.com, example.org'
#TEST_MODE_SEND_DATA=off

# After how many days Vocator deletes an entry of the activity log, which says who signed in and who
# changed what, with names and IP addresses. A whole number, 1 or more. Without it: 31.
#ACTIVITY_DAYS=31

# The country of phone numbers without a country code, for contacts without a country. Vocator uses it to
# see that 06 5550 1234 and +31 6 5550 1234 are the same number. Without it, an administrator chooses
# one in Vocator.
#DEFAULT_COUNTRY=NL

# The time zone, which decides when a day starts in the rules of segments. Without it, an
# administrator chooses one in Vocator.
#TIME_ZONE=Europe/Amsterdam

# Whether Dot, a small character, is in the setup and in empty lists: true or false. With false that is off
# for everyone. Without it, an administrator chooses in Vocator, and until then Dot is there. The error pages
# always show Dot.
#SHOW_DOT=false

# The websites that may show your forms, with a comma between them. example.com also allows
# www.example.com. Without it, an administrator chooses them in Vocator, and until then that is every
# website.
#FORM_WEBSITES='example.com, example.org'

# The only hosts that campaigns and plugins may send data to, with a comma between them: a domain,
# *.example.com for all its subdomains, an IP address or a subnet. Without it, an administrator chooses them
# in Vocator, and until then nothing goes to other systems.
#ALLOWED_HOSTS='shop.example.com, *.example.org, 10.0.0.0/24'

# From which IP addresses people can open Vocator. IP_LIST is on or off, and the addresses and ranges have a
# comma between them. Behind a web server, IP_ADDRESS_HEADER is the header with the address of the visitor,
# or connection for none. Each works without the others. Without them, administrators choose them in
# Vocator, and until then every address can open it. Put your own address on the list before you use on.
#IP_LIST=on
#IP_LIST_ADDRESSES='192.0.2.7, 198.51.100.0/24'
#IP_ADDRESS_HEADER=X-Forwarded-For

# Website tracking. Without these, someone chooses them in Vocator, and until then it is off. The websites
# that may send views, and those of them that send every view themselves, have a comma between them.
# TRACKING_MODE is count, or off to wait until the website allows it. With follow, Vocator stores who
# visits what without asking, which the EU does not allow. The views from the ignored IP addresses do
# not count, and neither does what is over the most views per minute from one address or one visitor.
# Visits stay for so many days, and anonymous contacts for so many days after their last visit.
#TRACKING=on
#TRACKING_WEBSITES='example.com, example.org'
#TRACKING_OWN_VIEWS=example.org
#TRACKING_MODE=count
#TRACKING_IGNORED_ADDRESSES='192.0.2.7, 198.51.100.0/24'
#TRACKING_PER_ADDRESS=1200
#TRACKING_PER_VISITOR=120
#TRACKING_VISIT_DAYS=730
#TRACKING_VISITOR_DAYS=90
# What the script notices besides pages, only for people whom it follows: scrolling to the bottom, links to
# other websites, downloads and searches. These are on, and what someone searches for is off until you
# switch it on, because people can type something personal there.
#TRACKING_BOTTOM=on
#TRACKING_LINKS=on
#TRACKING_DOWNLOADS=on
#TRACKING_SEARCHES=on
#TRACKING_SEARCH_WORDS=off
# With this key, the server of your website signs who a customer is that signed in there. At least 32
# characters. Without it, an administrator can make one in Vocator.
#TRACKING_KEY=

# An address for landing pages, on another domain than PUBLIC_URL that comes to the same Vocator. Nobody can
# sign in there, so it is safe to load a tag manager on them. Its code is the part for the head, between
# single quotes. Without these, an administrator fills them in in Vocator, and until then landing pages are
# at PUBLIC_URL, without a tag manager.
#PAGES_URL=https://pages.example.com
#PAGES_TAG_MANAGER='<script async src="https://tags.example.com/container.js"></script>'

# The line at the bottom of marketing emails without a link to unsubscribe. The link is a merge tag, with
# the words that people click after the |. Without it, an administrator chooses it in Vocator.
#UNSUBSCRIBE_LINE='You get this email because you are on our list. {{email:unsubscribe_link|Unsubscribe}}'
END
}

# One line of the crontab: the minutes and hours, seconds to wait, and the command.
line() {
  wait=
  [ "$2" = 0 ] || wait="sleep $2; "
  printf "%s %scd '%s' && %s compose exec -T app vocator %s > /dev/null\n" "$1" "$wait" "$folder" "$docker" "$3"
}

# The commands go in the order that they need from each other: first what changes contacts, then segments, then
# campaigns, then emails. They start a minute apart, or some seconds when they run more often than every 5
# minutes. A new command goes in here too, which install.test.ts checks.
write_crontab() {
  every=$((60 / times))
  printf '# Vocator in %s\n' "$folder"
  step=0
  for commands in 'import:run bulk-change:run' 'bounce:read form:entry:retry' segment:update campaign:run 'email:send duplicate:find'; do
    first=0
    seconds=0
    if [ "$every" -ge 5 ]; then first=$step; else seconds=$((step * every * 60 / 5)); fi
    if [ "$every" = 60 ]; then
      minutes=$first
    elif [ "$every" = 1 ]; then
      minutes='*'
    elif [ "$first" = 0 ]; then
      minutes="*/$every"
    else
      minutes="$first-59/$every"
    fi
    for command in $commands; do
      line "$minutes * * * *" "$seconds" "$command"
    done
    step=$((step + 1))
  done
  line '0 3 * * *' 0 cleanup:run
  line '30 3 * * *' 0 form:entry:clean-up
  line '45 3 * * *' 0 visit:clean-up
  line '0 4 * * *' 0 bin:clean-up
  line '30 7 * * *' 0 domain:check
  line '0 8 * * *' 0 api:app:notify
}

# Makes an empty file, and never replaces one, also not one that came after the check.
create() {
  (set -C && : > "$1") 2> /dev/null || fail "Could not make $1 in this folder."
  made="$made $1"
}

# When it stops halfway, nothing stays behind. The folders in data are still empty.
undo() {
  status=$?
  if [ "$finished" = no ]; then
    # shellcheck disable=SC2086
    rm -f $made
    [ ! -d data ] || rmdir data/* data 2> /dev/null || true
  fi
  exit "$status"
}

write_files() {
  made=
  finished=no
  trap undo EXIT
  trap 'exit 1' HUP INT TERM
  umask 077
  # Vocator runs as user 1000 in its container. With folders of someone else, it runs as that person instead.
  user=
  if [ "$storage" = folders ]; then
    mkdir data data/files data/plugins
    if [ "$database" = docker ]; then
      mkdir data/database
      # PostgreSQL has a user of its own, which has to pass through here to its files. Only it can read those.
      chmod 711 data/database
    fi
    if [ "$(id -u)" = 0 ]; then
      chown 1000:1000 data/files data/plugins
      # So that user can get to them.
      chmod 755 data
    elif [ "$(id -u)" != 1000 ]; then
      user="$(id -u):$(id -g)"
    fi
  fi
  create .env
  write_env > .env
  create compose.yaml
  write_compose > compose.yaml
  chmod 644 compose.yaml
  if [ "$crontab" = yes ]; then
    create crontab.txt
    write_crontab > crontab.txt
    chmod 644 crontab.txt
  fi
  docker compose config --quiet || fail 'Docker Compose cannot read what this script made. Please report this.'
  finished=yes
}

say_what_is_next() {
  printf '\nVocator %s is ready to start in %s.\n' "$version" "$folder"
  printf '\n1. Make the tables in the database, and start Vocator:\n\n'
  printf '   docker compose run --rm app vocator database:migrate\n'
  printf '   docker compose up --detach --wait\n'
  case $url in
    https://*)
      printf '\n2. Put a web server with https in front of http://localhost:%s:\n   %s/domain/\n' "$port" "$DOCS"
      printf '\n3. Open %s and make your account right away, because the first\n   visitor becomes the administrator.\n' "$url"
      next=4
      ;;
    *)
      printf '\n2. Open %s and make your account right away, because the first\n   visitor becomes the administrator.\n' "$url"
      next=3
      ;;
  esac
  if [ "$crontab" = yes ]; then
    printf '\n%s. Add the lines in crontab.txt to your crontab:\n\n' "$next"
    printf "   (crontab -l 2>/dev/null; cat crontab.txt) | crontab -\n"
  fi
  printf '\n'
}

main() {
  version=${VOCATOR_VERSION:-$RELEASE}
  image=${VOCATOR_IMAGE:-bastolen/vocator}
  host_network=no
  check_tools
  docker=$(command -v docker)
  check_folder
  ask_questions
  write_files
  say_what_is_next
}

main
