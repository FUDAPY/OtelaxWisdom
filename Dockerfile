FROM node:20-alpine AS base

WORKDIR /app

COPY package*.json ./

RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

COPY . .

EXPOSE 3000

USER node

CMD ["node", "src/index.js"]
