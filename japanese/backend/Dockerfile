# Japanese (Tiếng Nhật) backend (API). The UI lives in hub/frontend (hub repo).
# Build context is the japanese folder:
#   docker build -f backend/Dockerfile .
# ---------- Build: Spring Boot into a single jar ----------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src

# Download Maven dependencies first to reuse the cache when only code changes
COPY backend/pom.xml backend/
RUN cd backend && (mvn -B -q dependency:go-offline || true)

COPY backend backend
WORKDIR /src/backend
RUN mvn -B -DskipTests package

# ---------- Run ----------
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN groupadd --system app && useradd --system --gid app --no-create-home app
COPY --from=build /src/backend/target/japanese.jar app.jar
USER app

ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -Djava.io.tmpdir=/tmp"
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
