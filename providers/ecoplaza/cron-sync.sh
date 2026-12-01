#!/bin/bash
# What the weekly cron job inside the almaixera container actually runs.
#
# Cron gives a job an almost empty environment, so the credentials are read
# from /etc/almaixera-sync.env (written by docker/entrypoint.sh from the
# container's own environment) rather than inherited or put on the command
# line.
#
# Output goes to a log file and, so `docker logs` shows it too, to PID 1's
# stdout. A lock file keeps a slow run from overlapping the next one. At the
# end a report email goes out when SMTP_* credentials are set (see
# notify_email.py in this directory).
set -uo pipefail

ENV_FILE=${SYNC_ENV_FILE:-/etc/almaixera-sync.env}
LOG_DIR=${SYNC_LOG_DIR:-/var/log/almaixera}
LOG=$LOG_DIR/ecoplaza-sync.log
# Names of what this run created/updated/disabled, written by
# upload_to_almaixera.py --report; it is the body of the OK email.
REPORT=$LOG_DIR/ecoplaza-sync-report.txt
LOCK=/var/lock/almaixera-ecoplaza-sync.lock

mkdir -p "$LOG_DIR" "$(dirname "$LOCK")"

# shellcheck disable=SC1090
[ -f "$ENV_FILE" ] && . "$ENV_FILE"

# The env file defines these as shell variables; the notifier is a child
# process, so they have to be exported for it to see them.
export SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD SMTP_TO

: "${ALMAIXERA_URL:=http://127.0.0.1:5000}"
: "${ALMAIXERA_USER:=admin}"
: "${OUTPUT:=/var/lib/almaixera/providers/ecoplaza/products.json}"
export ALMAIXERA_URL ALMAIXERA_USER ALMAIXERA_PASSWORD OUTPUT

run() {
    echo "=============================================================="
    echo "[ecoplaza-sync] starting $(date -Iseconds)"
    if [ -z "${ALMAIXERA_PASSWORD:-}" ]; then
        echo "[ecoplaza-sync] ERROR: no ALMAIXERA_PASSWORD in $ENV_FILE, aborting"
        return 1
    fi
    rm -f "$REPORT"
    /app/providers/ecoplaza/sync.sh ${SYNC_ARGS:-} --report "$REPORT" 2>&1
    local status=$?
    echo "[ecoplaza-sync] finished $(date -Iseconds) with status $status"
    return $status
}

# flock -n: if last week's run is somehow still going, skip rather than pile up.
exec 9>"$LOCK"
if ! flock -n 9; then
    echo "[ecoplaza-sync] another run is still in progress, skipping" >>"$LOG"
    exit 0
fi

# Email the outcome with the SMTP_* credentials the env file provides (see
# notify_email.py in this directory). Without them the job stays silent, and
# a failed send never alters the run status. The subject and body are built
# before the pipeline: bash expands the words of a pipeline's right side in
# the parent scope, so a variable assigned inside the left side would be
# unbound there (a real crash under set -u).
notify_email() {
    local status=$1 subject body
    if [ "$status" -eq 0 ]; then
        subject="[almaixera] ecoplaza sync OK ($(date '+%d/%m %H:%M'))"
        if [ -s "$REPORT" ]; then
            body=$(cat "$REPORT")
        else
            body=$(tail -n 15 "$LOG")
        fi
    else
        subject="[almaixera] ecoplaza sync FAILED (status $status)"
        body=$(tail -n 50 "$LOG")
    fi
    printf '%s' "$body" | python3 /app/providers/ecoplaza/notify_email.py --subject "$subject" >>"$LOG" 2>&1 \
        || echo "[ecoplaza-sync] WARNING: notification email not sent" >>"$LOG"
}

status=0
if [ -w /proc/1/fd/1 ]; then
    run 2>&1 | tee -a "$LOG" > /proc/1/fd/1
    status=${PIPESTATUS[0]}
else
    run >>"$LOG" 2>&1 || status=$?
fi
notify_email "$status"
exit "$status"
