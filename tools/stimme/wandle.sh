#!/usr/bin/env bash
# Wandelt gesprochene WAV-Dateien in kleine MP3-Dateien für die App (eine Spur, 24 kHz, 48 kbit/s, gleiche Lautheit).
# Vorweg eine Viertelsekunde Stille: wacht die Tonausgabe des Handys erst auf, geht sonst die erste Silbe verloren.
#   tools/stimme/wandle.sh <ordner mit de/ und en/ voller .wav> [zielordner, Standard app/ton]
set -euo pipefail
QUELLE="$1"; ZIEL="${2:-$(dirname "$0")/../../app/ton}"
find "$QUELLE" -name '*.wav' | sort | while read -r wav; do
    teil="${wav#"$QUELLE"/}"; mp3="$ZIEL/${teil%.wav}.mp3"
    mkdir -p "$(dirname "$mp3")"
    ffmpeg -nostdin -loglevel error -y -i "$wav" -af "adelay=250:all=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=24000" -ac 1 -ar 24000 -c:a libmp3lame -b:a 48k -map_metadata -1 "$mp3"
    printf '%s  %s Bytes\n' "${teil%.wav}.mp3" "$(stat -c %s "$mp3")"
done
