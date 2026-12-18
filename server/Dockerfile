# node:22-bookworm-slim, resolved 2026-11-09
FROM node:22-bookworm-slim@sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d
ENV NODE_ENV=production \
    SHELLHERD_SERVER_DATA=/data \
    SHELLHERD_SERVER_HOST=0.0.0.0 \
    SHELLHERD_SERVER_PORT=8787
WORKDIR /app
COPY server/main.mjs ./server/main.mjs
COPY scripts/sync-prototype/server.mjs scripts/sync-prototype/server-access.mjs scripts/sync-prototype/http-proof.mjs scripts/sync-prototype/account-auth.mjs scripts/sync-prototype/account-init.mjs scripts/sync-prototype/rate-limit.mjs scripts/sync-prototype/vault-file-wire.mjs scripts/sync-prototype/rendezvous.mjs scripts/sync-prototype/device-proof.mjs scripts/sync-prototype/device-name.mjs scripts/sync-prototype/device-roster.mjs scripts/sync-prototype/sync-object-wire.mjs scripts/sync-prototype/object-store.mjs scripts/sync-prototype/user-registry.mjs ./scripts/sync-prototype/
COPY src/shared/sync-server-url.mjs src/shared/version-compare.mjs ./src/shared/
COPY package.json ./package.json
RUN mkdir /data && chown node:node /data && chmod 0700 /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "const http=require('node:http');const o=process.env.SHELLHERD_SERVER_SOCKET?{socketPath:process.env.SHELLHERD_SERVER_SOCKET,path:'/v1/info'}:'http://127.0.0.1:8787/v1/info';const q=http.get(o,r=>{let b='';r.on('data',c=>b+=c);r.on('end',()=>{try{process.exit(r.statusCode===200&&JSON.parse(b).rendezvous===true?0:1)}catch{process.exit(1)}})});q.setTimeout(3000,()=>process.exit(1));q.on('error',()=>process.exit(1))"
ENTRYPOINT ["node", "server/main.mjs"]
CMD ["serve"]
