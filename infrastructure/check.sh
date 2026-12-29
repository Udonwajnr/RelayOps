#!/bin/sh
# Checks the Prometheus configuration, the alert rules and their tests.
# Needs Docker, but no running service.
set -eu
cd "$(dirname "$0")"
image=$(sed -n 's/^ *image: \(prom\/prometheus:.*\)$/\1/p' docker-compose.yml)
promtool() {
  docker run --rm --network none --entrypoint promtool \
    -v "$PWD/prometheus:/etc/prometheus:ro" -w /etc/prometheus "$image" "$@"
}
# --syntax-only: the token file exists only in the running container.
promtool check config --syntax-only prometheus.yml
promtool check rules rules/relayops.yml
promtool test rules tests/relayops.test.yml
