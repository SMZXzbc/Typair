FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317 DATA_DIR=/app/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY web ./web
COPY scripts/backup-data.mjs ./scripts/backup-data.mjs
COPY scripts/check-release-public.mjs scripts/configure-service.mjs ./scripts/
COPY scripts/safety-admin.mjs ./scripts/safety-admin.mjs
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:4317/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server/main.mjs"]
