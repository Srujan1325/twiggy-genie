FROM node:24-alpine
WORKDIR /app
COPY *.js package.json ./
COPY data ./data
COPY public ./public

# Test actual HTTP and JSON-RPC against a disposable in-memory database.
USER node
RUN set -eu; DB=:memory: node server.js & pid=$!; \
    trap 'kill "$pid" || true' EXIT; \
    node -e "const ping = async () => { for (let i = 0; i < 80; i++) { try { if ((await fetch('http://127.0.0.1:3000/api/config')).ok) return } catch {} await new Promise(r=>setTimeout(r,100)) } process.exit(1) }; ping()" && node smoke.js

# Volumes hide build-time ownership. Prepare only the SQLite directory
# after mounting, then drop privileges before starting the web server.
USER root
ENV HOST=0.0.0.0 PORT=3000 DB=/state/twiggy.db
EXPOSE 3000
CMD ["sh","-ec","mkdir -p /state && chown node:node /state && exec su -s /bin/sh node -c 'exec node server.js'"]
