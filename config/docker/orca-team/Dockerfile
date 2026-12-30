# The Orca Team server for Linux containers. Build it from the release bundle (see
# docs/orca-team/docker.md); compose.yaml supplies the arguments.
ARG GH_VERSION=2.108.0

# One stage for each type of processor. Docker names it TARGETARCH, and only that stage is downloaded.
# A checksum mismatch stops the build.
FROM scratch AS files-arm64
ARG GH_VERSION ORCA_TEAM_SERVER_URL ORCA_TEAM_SERVER_SHA256
ADD --checksum=sha256:46bb1b078dc84ce817b6a14dc1eeb3e1d7c7e6c16f61a84b73ed8a2f4466df02 \
  https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_arm64.tar.gz /gh.tar.gz
ADD --checksum=sha256:${ORCA_TEAM_SERVER_SHA256} ${ORCA_TEAM_SERVER_URL} /server.tar.gz

FROM scratch AS files-amd64
ARG GH_VERSION ORCA_TEAM_SERVER_URL_X64 ORCA_TEAM_SERVER_SHA256_X64
ADD --checksum=sha256:09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e \
  https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_amd64.tar.gz /gh.tar.gz
ADD --checksum=sha256:${ORCA_TEAM_SERVER_SHA256_X64} ${ORCA_TEAM_SERVER_URL_X64} /server.tar.gz

FROM files-${TARGETARCH} AS files

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS downloads
# Emulating another processor is slow, and people's own accounts don't work in it.
ARG BUILDARCH TARGETARCH
RUN [ "$BUILDARCH" = "$TARGETARCH" ] || { echo "This would build for $TARGETARCH, but this computer has $BUILDARCH. Run: unset DOCKER_DEFAULT_PLATFORM" >&2; exit 1; }
COPY --from=files /gh.tar.gz /server.tar.gz /tmp/
RUN mkdir -p /out/bin /out/orca-server \
  && tar -xzf /tmp/gh.tar.gz -C /out --strip-components=1 --wildcards '*/bin/gh' \
  && tar -xzf /tmp/server.tar.gz -C /out/orca-server --strip-components=1 --no-same-owner \
  && test -f /out/orca-server/out/web/web-index.html \
  && test -f /out/orca-server/orcad/team-store-worker-entry.js

# Claude Code and Codex at the versions, and with the hashes, in the lockfile. npm also fetches the
# build for musl systems, which this image can't use.
COPY agents/package.json agents/package-lock.json /opt/agents/
RUN cd /opt/agents && npm ci --omit=dev --no-audit --no-fund \
  && rm -rf node_modules/@anthropic-ai/claude-code-linux-*-musl

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS account-helper
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev
COPY orca-as.c /
RUN gcc -O2 -Wall -Wextra -Werror -static -o /orca-as /orca-as.c

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    acl bash bubblewrap ca-certificates curl fd-find file git git-lfs jq less libcap2-bin make nano nftables openssh-client \
    patch procps python3 python3-venv ripgrep rsync tini tree unzip util-linux vim-tiny xz-utils zip \
  && rm -rf /var/lib/apt/lists/*

COPY --from=downloads /out/bin/gh /usr/local/bin/gh
COPY --from=downloads /out/orca-server /opt/orca-server
COPY --from=downloads /opt/agents /opt/agents
RUN ln -s /opt/agents/node_modules/.bin/claude /opt/agents/node_modules/.bin/codex /usr/local/bin/ \
  && claude --version && codex --version && gh --version

COPY --chmod=755 entrypoint.sh firewall.sh /usr/local/lib/orca-team/
COPY --chmod=755 orca-team.mjs /usr/local/bin/orca-team
COPY --chmod=755 orca-preview.mjs /usr/local/bin/orca-preview
COPY --chmod=644 keep-app.mjs agent-notes.md /usr/local/lib/orca-team/
COPY --chmod=644 memory-note.sh /etc/profile.d/orca-team-memory.sh

# What every Claude and Codex here is told, whoever runs it. Orca itself tells Codex in chats.
RUN install -d /etc/claude-code /etc/codex \
  && cp /usr/local/lib/orca-team/agent-notes.md /etc/claude-code/CLAUDE.md \
  && { echo "developer_instructions = '''"; cat /usr/local/lib/orca-team/agent-notes.md; echo "'''"; } >/etc/codex/config.toml

# One fixed, unprivileged account. Its home, the profile and the workspaces are volumes; the machine
# id sits beside the key that seals saved secrets, because that key is bound to it.
RUN userdel -r node \
  && groupadd --gid 10001 orca && useradd --uid 10001 --gid orca --shell /bin/bash --no-create-home --home-dir /home/orca orca \
  && install -d -o orca -g orca -m 700 /home/orca /home/orca/.orca /data /workspaces \
  && ln -sfn /home/orca/.orca/machine-id /etc/machine-id \
  && { seq 20001 22000; seq 30001 32000; } | awk '{print "p"$1":x:"$1":"$1"::/home/orca/people/"$1"/home:/bin/bash"}' >>/etc/passwd \
  && { seq 20001 22000; seq 30001 32000; } | awk '{print "p"$1":x:"$1":"}' >>/etc/group \
  && echo '[ "$(id -u)" = 0 ] || PATH="$HOME/.local/bin:$PATH:/opt/orca-server/bin"' >/etc/profile.d/orca-team.sh

# Members can't list the folders above their project. Next.js watches those for some settings, and tries again
# without end, using a whole processor core, unless the topmost of them refuses it too.
RUN chgrp orca /home && chmod 751 /home

# The one program that may change account, for the server only. It works only when compose.accounts.yaml
# gives the container those two rights. No other program here keeps a way to gain rights.
COPY --from=account-helper /orca-as /usr/local/lib/orca-team/orca-as
RUN find / -xdev -type f -perm /6000 -exec chmod a-s {} + \
  && chown root:orca /usr/local/lib/orca-team/orca-as && chmod 0750 /usr/local/lib/orca-team/orca-as \
  && setcap cap_setuid,cap_setgid+ep /usr/local/lib/orca-team/orca-as \
  && git config --system --add safe.directory '*'

# Root runs the health check and the firewall setup when the firewall is on. So nothing here may point at
# a folder members can write to; the entrypoint adds those after it has given up root.
#
# NEXT_DISABLE_MEM_OVERRIDE: a Next.js dev server otherwise lets itself use half of the whole computer's memory,
# whatever the container's limit is. Node's own limit follows the container.
ENV LANG=C.UTF-8 \
  SHELL=/bin/bash \
  PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/orca-server/bin \
  DISABLE_AUTOUPDATER=1 \
  NEXT_DISABLE_MEM_OVERRIDE=1 \
  ORCA_USER_DATA_PATH=/data/profile \
  ORCA_TEAM_MODE=1 \
  ORCA_TEAM_SERVICE_USER=orca \
  ORCA_TEAM_PROTECTED_PATHS=/var/run/docker.sock:/run/docker.sock

USER orca
WORKDIR /workspaces
VOLUME ["/home/orca", "/data", "/workspaces"]
EXPOSE 6768
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --start-interval=3s --retries=3 \
  CMD ["/usr/bin/curl", "-q", "-fsS", "-o", "/dev/null", "http://127.0.0.1:6768/web-index.html"]
ENTRYPOINT ["/usr/local/lib/orca-team/entrypoint.sh"]
CMD ["orca-ide", "serve", "--supervise", "--no-pairing", "--port", "6768", "--bind", "0.0.0.0"]
