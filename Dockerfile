FROM node:24-bookworm-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=4173 BRIEFREADY_DB=/data/briefready.db BRIEFREADY_SECURE_COOKIE=1
RUN mkdir /data && chown node:node /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node server.mjs workspace.mjs project.mjs checks.mjs intake.mjs integrations.mjs backup.mjs proof.mjs jobs.mjs runner.mjs gateway.mjs ./
COPY --chown=node:node dist ./dist
USER node
EXPOSE 4173
VOLUME ["/data"]
CMD ["node", "server.mjs"]
