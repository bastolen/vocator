FROM node:26-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.15.0
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY plugin-kit/package.json plugin-kit/
COPY ui-kit/package.json ui-kit/
RUN pnpm install --frozen-lockfile --filter @vocator/web...
COPY plugin-kit plugin-kit
COPY ui-kit ui-kit
COPY web web
RUN pnpm --filter @vocator/web build
# Keep only the packages the server needs while running.
RUN rm -rf node_modules */node_modules && pnpm install --frozen-lockfile --prod --filter @vocator/server

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PLUGINS_DIR=/plugins
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server/node_modules server/node_modules
COPY --from=build /app/web/dist web/dist
COPY server server
RUN ln -s /app/server/src/cli.ts /usr/local/bin/vocator && mkdir /plugins && chown node /plugins
USER node
VOLUME /plugins
EXPOSE 4000
CMD ["vocator", "start"]
