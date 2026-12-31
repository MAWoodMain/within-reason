FROM node:26-alpine
RUN apk add --no-cache docker-cli docker-cli-compose && docker compose version
WORKDIR /controller
COPY *.mjs ./
CMD ["node","agent.mjs"]
