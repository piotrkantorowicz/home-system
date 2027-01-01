# Home System UI image: the Vite build served by unprivileged nginx on 8080. Build context is src/ui:
#   docker build -t home-system-ui src/ui
# Nothing environment-specific is baked in: mount config.js over /usr/share/nginx/html/config.js
# (see public/config.js), and the sign-in server's origin into /etc/nginx/site.d (see nginx.conf).
# Runs with a read-only root filesystem when /tmp is writable.

FROM node:24-alpine AS build
WORKDIR /ui
COPY package.json package-lock.json ./
# --ignore-scripts: `prepare` installs git hooks from the repo root, which is not in this context.
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31-alpine AS runtime
# Mainline, not stable: the stable tag lagged nginx CVE fixes (#837). The base image
# also lags Alpine's security fixes; the Trivy gate fails on fixed CVEs otherwise.
USER root
RUN apk upgrade --no-cache
USER 101
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /ui/dist /usr/share/nginx/html
EXPOSE 8080
