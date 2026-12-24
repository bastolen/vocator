FROM node:26-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.15.0
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY patches patches
COPY server/package.json server/
COPY web/package.json web/
COPY plugin-kit/package.json plugin-kit/
COPY ui-kit/package.json ui-kit/
COPY emails/package.json emails/
# The web build also reads some files of the server.
RUN pnpm install --frozen-lockfile --filter @vocator/web... --filter @vocator/emails --filter @vocator/server
COPY plugin-kit plugin-kit
COPY ui-kit ui-kit
COPY emails emails
COPY web web
COPY server server
RUN pnpm --filter @vocator/web --filter @vocator/emails build
# Keep only the packages the server needs while running.
RUN rm -rf node_modules */node_modules && pnpm install --frozen-lockfile --prod --filter @vocator/server

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PLUGINS_DIR=/plugins
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server/node_modules server/node_modules
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/emails/package.json emails/
COPY --from=build /app/emails/dist emails/dist
COPY server server
RUN ln -s /app/server/src/cli.ts /usr/local/bin/vocator && mkdir /plugins && chown node /plugins
USER node
VOLUME /plugins
EXPOSE 4000
CMD ["vocator", "start"]
