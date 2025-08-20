# web Dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --production
COPY public ./public
COPY server.js ./server.js
EXPOSE 3000
CMD ["npm","start"]
