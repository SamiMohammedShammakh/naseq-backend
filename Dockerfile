# نَسَق | NASEQ — صورة الخادم (API فقط)
# Node 22.13+ مطلوب لـ node:sqlite. sharp يحمل libvips جاهزة لـ glibc، فتكفي صورة slim.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/var/data/naseq.db \
    MEDIA_DIR=/var/data/media
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY scripts ./scripts
COPY assets-src ./assets-src
COPY demo-upload-kit ./demo-upload-kit
# الصورة = API فقط. الواجهة ولوحة الإدارة تُنشران على Netlify (المستودع naseq-web) وتصلان للخادم عبر الوكيل.
ENV STATIC_DIR=none
RUN mkdir -p /var/data && chown -R node:node /var/data /app
USER node
EXPOSE 3000
VOLUME ["/var/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings=ExperimentalWarning", "scripts/start-hosted.mjs"]
