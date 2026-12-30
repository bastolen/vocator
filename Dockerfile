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
# npm installs the plugins, and can only write to /tmp besides their folder.
ENV NODE_ENV=production IN_DOCKER=true HOST=0.0.0.0 PLUGINS_DIR=/plugins FILES_DIR=/files npm_config_cache=/tmp/npm npm_config_update_notifier=false
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server/node_modules server/node_modules
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/emails/package.json emails/
COPY --from=build /app/emails/dist emails/dist
COPY server server
# For vocator --version.
COPY package.json ./
COPY LICENSE NOTICE PLUGIN_EXCEPTION.md ./
COPY LICENSES LICENSES
# There is no pnpm in here, but `pnpm admin:create` does the same as `vocator admin:create`.
RUN ln -s /app/server/src/cli.ts /usr/local/bin/vocator \
  && ln -s /app/server/src/cli.ts /usr/local/bin/pnpm \
  && mkdir /plugins /files && chown node /plugins /files
USER node
VOLUME /plugins /files
EXPOSE 4000
# Also fails when the database does not answer.
HEALTHCHECK --start-period=60s --start-interval=1s --interval=30s --timeout=5s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 4000}/api/health`).then(({ ok }) => process.exit(ok ? 0 : 1), () => process.exit(1))"]
CMD ["vocator", "start"]
