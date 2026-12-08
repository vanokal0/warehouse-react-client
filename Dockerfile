# Production image for Railway: build the Vite app, serve the static bundle with nginx (no Vite dev server).
# VITE_* values are baked into the bundle at build time; Railway passes service variables as build args.

FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ARG VITE_BACKEND_API_URL
ARG VITE_GUEST_APP_BASE_URL
ARG VITE_GOOGLE_MAPS_API_KEY
ENV VITE_BACKEND_API_URL=$VITE_BACKEND_API_URL \
    VITE_GUEST_APP_BASE_URL=$VITE_GUEST_APP_BASE_URL \
    VITE_GOOGLE_MAPS_API_KEY=$VITE_GOOGLE_MAPS_API_KEY

# Fail the build instead of shipping a bundle that calls "undefined/...".
RUN test -n "$VITE_BACKEND_API_URL" || (echo "VITE_BACKEND_API_URL is required" >&2 && exit 1)
RUN npm run build

# Deployed-commit marker for post-deployment smoke checks (Railway provides the commit SHA for GitHub deploys).
ARG RAILWAY_GIT_COMMIT_SHA
RUN printf '{"commit":"%s"}\n' "${RAILWAY_GIT_COMMIT_SHA:-unknown}" > dist/version.json

FROM nginx:1.27-alpine
# Rendered by the nginx image entrypoint (envsubst) with the PORT provided by Railway.
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV PORT=8080
EXPOSE 8080

