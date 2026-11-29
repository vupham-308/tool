# API only: the UI lives in hub/frontend (static files served by nginx).
# Build in this folder:  docker build -t answer-sheet .
# ---------- Build ----------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src

# Download Maven dependencies first to reuse the cache when only code changes
COPY pom.xml .
RUN mvn -B -q dependency:go-offline || true

COPY src src
RUN mvn -B -DskipTests package

# ---------- Run ----------
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN groupadd --system app && useradd --system --gid app --no-create-home app
COPY --from=build /src/target/answer-sheet.jar app.jar
USER app

ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -Djava.io.tmpdir=/tmp"
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
