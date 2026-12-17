FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY *.js ru*.txt ./
COPY web ./web
COPY model ./model
RUN mkdir data && chown node:node data
USER node
ENV NODE_ENV=production
CMD ["node", "index.js"]
