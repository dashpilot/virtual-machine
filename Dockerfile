FROM node:22-alpine

RUN apk add --no-cache \
    git \
    openssh-client \
    python3 \
    py3-pip \
    make \
    g++ \
    bash \
  && corepack enable

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

ENV PORT=80
ENV NODE_ENV=production
ENV TMP_DIR=/tmp/builds

EXPOSE 80

CMD ["node", "src/index.js"]
