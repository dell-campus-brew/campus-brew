# Campus Brew API image. Build from the project root:
#   docker build -f api/Dockerfile -t campus-brew-api .
FROM node:20-alpine

WORKDIR /app

COPY api/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund

COPY api/server.js api/db.js ./
# db.js reads the schema and seed files from /db
COPY db /db

ENV NODE_ENV=production
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
