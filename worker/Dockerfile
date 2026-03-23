FROM node:24-bookworm@sha256:b2b2184ba9b78c022e1d6a7924ec6fba577adf28f15c9d9c457730cc4ad3807a

RUN apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      openssl openssh-server curl ca-certificates gettext-base git wget \
      build-essential python3 python3-pip jq netcat-traditional iputils-ping \
      procps vim unzip zip tar gzip bzip2 xz-utils sed mawk grep dnsutils \
      strace lsof rsync less nano file login sudo && \
    apt-get clean && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*

RUN useradd -m -u 1001 -s /bin/bash agent && \
    echo "agent ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/agent

ENV SHELL=/bin/bash

USER root
RUN mkdir -p /home/linuxbrew/.linuxbrew && chown -R agent:agent /home/linuxbrew

USER agent
RUN curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh | bash

USER root
RUN mkdir -p /home/agent/.ssh /home/agent/ssh /home/agent/.openclaw /home/agent/openclaw \
             /home/agent/.npm-global /home/agent/.local/share/pnpm && \
    ssh-keygen -t ed25519 -f /home/agent/ssh/ssh_host_ed25519_key -N "" && \
    chmod 700 /home/agent/.ssh && \
    printf '%s\n' '[ -n "$BASH_VERSION" ] && [ -f "$HOME/.bashrc" ] && . "$HOME/.bashrc"' > /home/agent/.profile && \
    echo 'eval "$(/home/linuxbrew/.linuxbrew/bin/brew shellenv)"' >> /home/agent/.bashrc && \
    echo 'export PATH="/home/agent/.npm-global/bin:${PATH}"' >> /home/agent/.bashrc && \
    ln -s /home/linuxbrew/.linuxbrew/bin/brew /usr/local/bin/brew && \
    chmod +x /usr/local/bin/brew && \
    chown -R agent:agent /home/agent

USER agent
ARG OPENCLAW_VERSION=2026.2.22
RUN npm config set prefix "/home/agent/.npm-global" && \
    npm install -g pnpm bun openclaw@${OPENCLAW_VERSION} && \
    /home/agent/.npm-global/bin/pnpm setup

COPY --chown=agent:agent patch-streaming.js /tmp/patch-streaming.js
RUN node /tmp/patch-streaming.js && rm /tmp/patch-streaming.js
RUN grep -q 'nonStreamParams' /home/agent/.npm-global/lib/node_modules/openclaw/node_modules/@mariozechner/pi-ai/dist/providers/openai-completions.js \
    && grep -q 'stream: false' /home/agent/.npm-global/lib/node_modules/openclaw/node_modules/@mariozechner/pi-ai/dist/providers/openai-completions.js \
    && grep -q '_shouldStream' /home/agent/.npm-global/lib/node_modules/openclaw/node_modules/@mariozechner/pi-ai/dist/providers/openai-completions.js \
    && echo "patch-streaming: verification passed" \
    || (echo "patch-streaming: verification FAILED" >&2 && exit 1)

USER root
COPY entrypoint.sh /app/entrypoint.sh
COPY openclaw.json.template /app/openclaw.json.template
COPY streaming.json /app/streaming.json
RUN chmod +x /app/entrypoint.sh

ENV NODE_ENV=production
ENV PNPM_HOME="/home/agent/.local/share/pnpm"
ENV PATH="/home/agent/.npm-global/bin:/home/agent/.local/share/pnpm:/home/linuxbrew/.linuxbrew/bin:/home/linuxbrew/.linuxbrew/sbin:${PATH}"
WORKDIR /home/agent

EXPOSE 18789 18790 2222

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["openclaw", "gateway", "run", "--bind", "lan", "--port", "18789"]
