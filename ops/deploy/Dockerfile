FROM docker:28-cli

RUN apk add --no-cache git bash

WORKDIR /repo

COPY ops/deploy/auto-deploy.sh /usr/local/bin/auto-deploy.sh
RUN chmod +x /usr/local/bin/auto-deploy.sh

ENTRYPOINT ["/usr/local/bin/auto-deploy.sh"]

