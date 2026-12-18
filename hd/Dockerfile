FROM node:22-alpine
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export SSL_CERT_FILE=/run/secrets/ca; fi; apk add --no-cache ffmpeg
COPY --chmod=0444 worker.mjs /worker.mjs
USER node
CMD ["node","/worker.mjs"]
