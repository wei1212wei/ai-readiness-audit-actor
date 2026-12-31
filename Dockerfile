FROM node:22-alpine
WORKDIR /usr/src/app
COPY package.json ./
COPY src ./src
COPY .actor ./.actor
CMD ["node", "src/main.js"]
