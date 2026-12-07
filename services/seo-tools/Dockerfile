FROM node:24-bookworm-slim
WORKDIR /opt/rubi
ENV NODE_ENV=production SEO_TOOL_ASSETS=/opt/rubi/assets HOST=0.0.0.0 PORT=4311
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/* \
    && npm install --global @anthropic-ai/claude-code@2.1.337 && npm cache clean --force
COPY services/seo-tools/package*.json ./services/seo-tools/
RUN npm ci --prefix services/seo-tools --ignore-scripts --omit=dev
COPY services/seo-tools/prepare.mjs services/seo-tools/upstreams.json ./services/seo-tools/
RUN node services/seo-tools/prepare.mjs
COPY services/assistant/*.mjs ./services/assistant/
COPY services/seo-tools/*.mjs ./services/seo-tools/
USER node
CMD ["node", "services/seo-tools/server.mjs"]
