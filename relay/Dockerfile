FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs ./
RUN npm install --omit=dev --no-audit --no-fund
USER node
EXPOSE 7447
CMD ["node", "server.mjs"]
