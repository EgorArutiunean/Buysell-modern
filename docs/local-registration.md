# Try account registration locally

Use Node 24, Docker Compose, mkcert and Google Chrome. Run these commands in the project root.
The first command creates a local database password. Keep the same file on subsequent runs.

```sh
test -e .env || (umask 077; echo DB_PASSWORD=$(openssl rand -hex 32) > .env)
mkcert -install
mkdir -p .local
mkcert -cert-file .local/localhost.pem -key-file .local/localhost-key.pem localhost 127.0.0.1
docker compose up -d --wait
npm ci
npm run migrate
npm run build
npm start
```

Open [Create your account](https://localhost:3107) and enter a name, email and password.
Open the [local inbox](http://localhost:18027) and follow the verification link.
Opening the page leaves the link usable. Choose **Confirm verification** once.
Choosing it again shows that the link has already been used. All mail stays in the local inbox.

Run `npm run lint && npm run typecheck && npm test` to exercise this flow with Ana and Ben.
Each test run uses new addresses. Sign-in and session lookup are pending the cooldown decision.
