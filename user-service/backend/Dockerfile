# Build context is this folder (there is no frontend):
#   docker build -t user-service .
# ---------- Build ----------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -B -q dependency:go-offline || true
COPY src src
RUN mvn -B -DskipTests package

# ---------- Run ----------
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN groupadd --system app && useradd --system --gid app --no-create-home app \
    && mkdir -p /data && chown app:app /data
COPY --from=build /src/target/user-service.jar app.jar
USER app

ENV JAVA_OPTS="-XX:MaxRAMPercentage=75" \
    JWT_KEY_FILE=/data/jwt-private.pem
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
