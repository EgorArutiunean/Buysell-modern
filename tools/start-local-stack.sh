#!/bin/sh
set -eu

network=supabase_local_buysell-modern
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

if ! docker info >/dev/null 2>&1; then
  printf >&2 'Docker is unavailable; start Docker and check your permissions.\n'
  exit 1
fi

if ! docker network inspect "$network" >/dev/null 2>&1; then
  docker network create --driver bridge \
    --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
fi

binding=$(docker network inspect --format '{{ index .Options "com.docker.network.bridge.host_binding_ipv4" }}' "$network")
driver=$(docker network inspect --format '{{ .Driver }}' "$network")
ipv6=$(docker network inspect --format '{{ .EnableIPv6 }}' "$network")
if [ "$binding" != 127.0.0.1 ] || [ "$driver" != bridge ] || [ "$ipv6" != false ]; then
  printf >&2 'Refusing to start: Docker network %s does not default to localhost binding.\n' "$network"
  exit 1
fi

for container in supabase_db_buysell-modern supabase_kong_buysell-modern supabase_inbucket_buysell-modern; do
  if docker container inspect "$container" >/dev/null 2>&1; then
    networks=$(docker container inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' "$container")
    case " $networks" in
      *" $network "*) ;;
      *) printf >&2 'Existing container %s uses a different network; stop the stack first.\n' "$container"; exit 1 ;;
    esac
  fi
done

supabase start --workdir "$root" --network-id "$network"

for container in supabase_db_buysell-modern supabase_kong_buysell-modern supabase_inbucket_buysell-modern; do
  if docker container inspect "$container" >/dev/null 2>&1; then
    addresses=$(docker container inspect --format '{{range $port, $bindings := .NetworkSettings.Ports}}{{range $bindings}}{{.HostIp}} {{end}}{{end}}' "$container")
    for address in $addresses; do
      if [ "$address" != 127.0.0.1 ]; then
        printf >&2 'Warning: %s has a non-localhost published port (%s). Stop the stack and check your Docker runtime.\n' "$container" "$address"
        exit 1
      fi
    done
  fi
done
