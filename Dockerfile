# The hub, and nothing else. There are no packages to install, so what runs is the code in this folder plus Node.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json ./
COPY hub ./hub
COPY link ./link
# The office's data lives in a volume that outlasts the container. Only the "node" user can read it.
RUN mkdir -m 700 /data && chown node:node /data
USER node
CMD ["node", "hub/main.js"]
