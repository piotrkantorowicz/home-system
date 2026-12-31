# syntax=docker/dockerfile:1
# Home System API image. Build context is the repository root:
#   docker build -f src/Apis/HomeSystem.REST/Dockerfile -t home-system-api .
# Configuration is runtime-only (environment variables / mounted appsettings); no secrets are baked in.

# The SDK runs on the build machine's platform and publishes for the image's.
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG TARGETARCH
WORKDIR /src
COPY global.json nuget.config Directory.Build.props Directory.Packages.props .editorconfig ./
# Project files first, so that a code change does not restore the packages again.
COPY --parents src/**/*.csproj ./
RUN dotnet restore src/Apis/HomeSystem.REST/HomeSystem.REST.csproj --arch $TARGETARCH
COPY src src
# One architecture only: a portable publish adds SkiaSharp's native libraries for every OS (over 400 MB).
RUN dotnet publish src/Apis/HomeSystem.REST/HomeSystem.REST.csproj \
    --no-restore \
    --configuration Release \
    --arch $TARGETARCH \
    --no-self-contained \
    --output /app \
    -p:UseAppHost=false

# Chiseled: no shell or package manager, so far fewer OS CVEs. `-extra` keeps ICU and tzdata
# (culture formatting, FindSystemTimeZoneById).
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra AS runtime
WORKDIR /app
COPY --from=build /app .
# The base image ships an unprivileged `app` user; listen on 8080 (non-root cannot bind 80).
USER $APP_UID
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "HomeSystem.REST.dll"]
