# Sonomedia (Golos Uzbekistana) ўз серверимизда. Render'дагидек Node 22, Debian (ffmpeg-static учун glibc керак).
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && node_modules/ffmpeg-static/ffmpeg -version | head -1
COPY . .
USER node
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
