# Local BuySell database reader

This optional tool opens a read-only copy of the legacy InterBase 7.1 database
(ODS 11.1). It reads the database file directly and decodes Windows-1251 text.
Docker is enough to run it. The reader is independent of the NestJS and React app.

## Run locally

From the repository root, set the source path to a private copy of the legacy
database. Run the commands as your regular user on macOS or Linux.

```sh
install -d -m 700 migration/legacy_work
install -m 400 /path/to/private/BUY_COPY.GDB migration/legacy_work/BUY_COPY.GDB
LEGACY_UID="$(id -u)" LEGACY_GID="$(id -g)" docker compose -f compose.legacy.yaml up --build -d --wait
```

If the working copy already exists, skip the first two commands. Open
[the local reader](http://127.0.0.1:8766/). The JSON API provides
`GET /api/tables` and `GET /api/rows?table=TABLE&limit=50&offset=0`.

The database contains personal data. The viewer has no sign-in screen and is
bound to localhost. Keep the original database in private storage and leave it
untouched. Keep database copies and real-data exports out of Git.

Stop the reader with `docker compose -f compose.legacy.yaml down`.
