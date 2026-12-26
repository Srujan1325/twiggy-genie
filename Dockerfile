FROM node:24-alpine
WORKDIR /app
COPY *.js package.json ./
COPY data ./data
COPY public ./public
RUN mkdir /state && chown node /state
USER node
ENV HOST=0.0.0.0 PORT=3000 DB=/state/twiggy.db
EXPOSE 3000
CMD ["node","server.js"]
