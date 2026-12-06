pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
        timeout(time: 15, unit: 'MINUTES')
    }

    environment {
        IMAGE = 'campus-brew'
    }

    stages {

        stage('Checkout') {
            steps {
                checkout scm
                sh 'echo "Building commit: $(git rev-parse --short HEAD)"'
            }
        }

        stage('Validate site') {
            steps {
                sh '''
                    set -e
                    echo "--- files ---"
                    ls -l
                    echo "--- required content ---"
                    test -s index.html
                    grep -q "<title>Campus Brew" index.html
                    grep -q "SOCA Building, second floor" index.html
                    grep -q "campus.brew@uol.pk" index.html
                    grep -q "STAFF_PIN" index.html
                    echo "HTML checks passed"
                '''
            }
        }

        stage('Build Docker image') {
            steps {
                sh 'docker build --pull -t $IMAGE:$BUILD_NUMBER -t $IMAGE:latest .'
            }
        }

        stage('Smoke test container') {
            steps {
                sh '''
                    set -e
                    docker rm -f campus-brew-test >/dev/null 2>&1 || true
                    docker run -d --name campus-brew-test $IMAGE:$BUILD_NUMBER

                    IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' campus-brew-test)
                    echo "Test container address: $IP"

                    echo "Waiting for the container to answer..."
                    for i in $(seq 1 30); do
                        if curl -fsS "http://$IP/" -o /tmp/page.html 2>/dev/null; then
                            echo "Up after ${i}s"
                            break
                        fi
                        sleep 1
                    done

                    test -s /tmp/page.html
                    grep -q "<title>Campus Brew" /tmp/page.html
                    curl -fsS "http://$IP/index.html" | grep -q "campus.brew@uol.pk"
                    echo "Smoke test passed"
                '''
            }
            post {
                always {
                    sh 'docker rm -f campus-brew-test >/dev/null 2>&1 || true'
                }
            }
        }

        stage('Publish') {
            steps {
                sh 'docker tag $IMAGE:$BUILD_NUMBER $IMAGE:latest'
                archiveArtifacts artifacts: 'index.html, nginx.conf, Dockerfile', fingerprint: true
            }
        }
    }

    post {
        success {
            echo "Campus Brew #${BUILD_NUMBER} built and tested. Image: campus-brew:${BUILD_NUMBER}"
        }
        failure {
            echo "Build #${BUILD_NUMBER} failed - check the stage log above."
        }
        always {
            sh 'docker image prune -f --filter "dangling=true" >/dev/null 2>&1 || true'
        }
    }
}
