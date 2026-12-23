# Only for getting OLD orders off Railway (before December 2026).
# The kitchen now runs on GitHub Pages + Supabase and does not use this file.
# Once you have the old orders, or don't need them, delete this file and the Railway project.
FROM alpine:3.20
ARG PB_VERSION=0.22.21
RUN apk add --no-cache unzip ca-certificates
ADD https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip /tmp/pb.zip
RUN unzip /tmp/pb.zip -d /pb/
# The orders are in the Railway volume mounted at /pb/pb_data. Open /_/ and sign in to see them.
EXPOSE 8080
CMD ["sh", "-c", "/pb/pocketbase serve --http=0.0.0.0:${PORT:-8080}"]
