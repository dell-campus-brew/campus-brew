// Jenkins pipeline for the Campus Brew website and its database.
//
// Stages: Checkout -> Validate -> Build images -> Start the stack ->
//         Test the database and API -> Publish
//
// The site, the API and PostgreSQL are started together with Docker Compose,
// so the pipeline proves that an order can really be saved and read back
// before anything is published. Needs Docker on the Jenkins agent.

pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
        timeout(time: 20, unit: 'MINUTES')
    }

    environment {
        IMAGE    = 'campus-brew'
        API_IMAGE = 'campus-brew-api'
        PROJECT  = 'campus-brew-ci'
        // Jenkins runs inside its own container, so "localhost" there is Jenkins itself,
        // not the machine where Compose publishes the port. Reach the host instead, on a
        // port of the pipeline's own so it never clashes with 8080 on a laptop.
        WEB_PORT = '8090'
        BASE_URL = 'http://host.docker.internal:8090'
    }

    stages {

        stage('Checkout') {
            steps {
                checkout scm
                sh 'echo "Building commit: $(git rev-parse --short HEAD)"'
            }
        }

        stage('Validate project') {
            steps {
                sh '''
                    set -e
                    echo "--- files ---"
                    ls -l
                    echo "--- website ---"
                    test -s index.html
                    grep -q "<title>Campus Brew" index.html
                    grep -q "SOCA Building, second floor" index.html
                    grep -q "campus.brew@uol.pk" index.html
                    grep -q "/api" index.html
                    echo "--- database ---"
                    test -s db/schema.sql
                    test -s db/seed.sql
                    grep -q "CREATE TABLE IF NOT EXISTS orders" db/schema.sql
                    grep -q "CREATE TABLE IF NOT EXISTS order_items" db/schema.sql
                    grep -q "CREATE TABLE IF NOT EXISTS menu_items" db/schema.sql
                    grep -q "CREATE TABLE IF NOT EXISTS staff_users" db/schema.sql
                    echo "--- api ---"
                    test -s api/server.js
                    grep -q "staff/login" api/server.js
                    echo "All content checks passed"
                '''
            }
        }

        stage('Build images') {
            steps {
                sh '''
                    set -e
                    docker build --pull -t $IMAGE:$BUILD_NUMBER .
                    docker build --pull -f api/Dockerfile -t $API_IMAGE:$BUILD_NUMBER .
                '''
            }
        }

        stage('Start the stack') {
            steps {
                sh '''
                    set -e
                    docker compose version >/dev/null 2>&1 || {
                        echo "Docker Compose plugin is not installed inside the Jenkins container."
                        echo "Install it once with:"
                        echo "docker exec -u root jenkins bash -c 'mkdir -p /usr/local/lib/docker/cli-plugins && curl -fsSL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose && chmod +x /usr/local/lib/docker/cli-plugins/docker-compose'"
                        exit 1
                    }
                    docker compose -p $PROJECT down -v >/dev/null 2>&1 || true
                    WEB_PORT=$WEB_PORT docker compose -p $PROJECT up -d --build

                    echo "Waiting for the website..."
                    for i in $(seq 1 60); do
                        if curl -fsS "$BASE_URL/api/health" >/tmp/health.json 2>/dev/null; then
                            echo "API up after ${i}s"; cat /tmp/health.json; break
                        fi
                        sleep 1
                    done
                    curl -fsS "$BASE_URL/api/health" | grep -q '"ok":true'
                '''
            }
        }

        stage('Test database and API') {
            steps {
                sh '''
                    set -e
                    echo "--- the site is served ---"
                    curl -fsS "$BASE_URL/" | grep -q "<title>Campus Brew"
                    echo "--- menu comes from the database ---"
                    curl -fsS "$BASE_URL/api/menu" | grep -q "Filter Coffee"
                    echo "--- pickup slots come from the database ---"
                    SLOT=$(curl -fsS "$BASE_URL/api/slots" | sed -n 's/.*"pickupAt":\\([0-9]*\\).*/\\1/p')
                    test -n "$SLOT"
                    echo "First slot: $SLOT"
                    echo "--- an order can be saved ---"
                    BODY="{\\"name\\":\\"Jenkins Test\\",\\"pickupAt\\":$SLOT,\\"items\\":[{\\"id\\":\\"filter\\",\\"qty\\":2}]}"
                    ORDER=$(curl -fsS -X POST "$BASE_URL/api/orders" -H 'content-type: application/json' -d "$BODY")
                    echo "$ORDER"
                    CODE=$(echo "$ORDER" | sed -n 's/.*"code":"\\(CB-[0-9]*\\)".*/\\1/p')
                    test -n "$CODE"
                    echo "--- and read back by its code ---"
                    curl -fsS "$BASE_URL/api/orders/$CODE" | grep -q '"total":500'
                    echo "--- the dashboard needs the staff PIN ---"
                    test "$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/api/orders")" = "401"
                    TOKEN=$(curl -fsS -X POST "$BASE_URL/api/staff/login" -H 'content-type: application/json' \\
                            -d '{"pin":"4747"}' | sed -n 's/.*"token":"\\([^"]*\\)".*/\\1/p')
                    test -n "$TOKEN"
                    curl -fsS -H "authorization: Bearer $TOKEN" "$BASE_URL/api/orders" | grep -q "$CODE"
                    echo "Database and API checks passed"
                '''
            }
            post {
                always {
                    sh 'docker compose -p $PROJECT logs --tail 60 api || true'
                }
            }
        }

        stage('Publish') {
            steps {
                sh '''
                    docker tag $IMAGE:$BUILD_NUMBER $IMAGE:latest
                    docker tag $API_IMAGE:$BUILD_NUMBER $API_IMAGE:latest
                '''
                archiveArtifacts artifacts: 'index.html, nginx.conf, Dockerfile, api/**, db/**, docker-compose.yml', fingerprint: true
            }
        }
    }

    post {
        success {
            echo "Campus Brew #${BUILD_NUMBER} built, tested with its database, and published."
        }
        failure {
            echo "Build #${BUILD_NUMBER} failed - check the stage log above."
        }
        always {
            sh 'docker compose -p $PROJECT down -v >/dev/null 2>&1 || true'
            sh 'docker image prune -f --filter "dangling=true" >/dev/null 2>&1 || true'
        }
    }
}
