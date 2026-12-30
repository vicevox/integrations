# Opens a public https address for the webhook deliveries of a local app. Source it in a test script:
#   . ../tools/tunnel.sh; open_tunnel APP_PORT PATH_PREFIX FOLDER    sets $public
#   close_tunnel
# It uses the port after APP_PORT, and ssh to localhost.run.

open_tunnel() {
  tunnel_log=$3/tunnel
  node ../tools/gate.mjs "$(($1 + 1))" "$1" "$2" & gate=$!
  ssh -T -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$3/hosts" -o ServerAliveInterval=20 \
    -R "80:127.0.0.1:$(($1 + 1))" nokey@localhost.run >"$tunnel_log" 2>&1 </dev/null & tunnel=$!
  public=
  for _ in $(seq 40); do
    public=$(grep -oE 'https://[a-z0-9.]+\.lhr\.life' "$tunnel_log" | head -1) && [ -n "$public" ] && return
    sleep 1
  done
  echo "The tunnel did not start."
  tail -5 "$tunnel_log"
  return 1
}

close_tunnel() {
  kill ${gate:-} ${tunnel:-} 2>/dev/null || true
}
