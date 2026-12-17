.PHONY: all install test coverage lint typecheck scan scan-local crew-test crew-verify crew-night crew-omega overnight pull-the-plug clean

SONAR_TOKEN ?=
SONAR_HOST_URL ?= https://sonarcloud.io
SCANNER_IMAGE ?= docker.io/sonarsource/sonar-scanner-cli:latest

all: lint typecheck test

install:
	python -m pip install -e ".[dev]"

test:
	pytest

coverage:
	pytest --cov=docsdrift --cov-report=term-missing --cov-report=xml:coverage.xml

lint:
	ruff check src tests

typecheck:
	mypy src

# Local SonarQube scan against SonarQube Cloud. Needs SONAR_TOKEN in the
# environment. The scanner runs in a container so nothing but the repository
# is visible to it.
scan:
	@test -n "$(SONAR_TOKEN)" || { echo "SONAR_TOKEN is not set"; exit 2; }
	podman run --rm \
		-e SONAR_TOKEN="$(SONAR_TOKEN)" \
		-e SONAR_HOST_URL="$(SONAR_HOST_URL)" \
		-v "$(CURDIR):/usr/src" \
		-w /usr/src \
		$(SCANNER_IMAGE) \
		-Dsonar.projectKey=llakterian_seshat \
		-Dsonar.organization=llakterian \
		-Dsonar.sources=src \
		-Dsonar.tests=tests \
		-Dsonar.python.version=3.11 \
		-Dsonar.python.coverage.reportPaths=coverage.xml \
		-Dsonar.sourceEncoding=UTF-8 \
		-Dsonar.qualitygate.wait=true \
		-Dsonar.qualitygate.timeout=600 \
		-Dsonar.scm.disabled=true

# Same as scan, but without the container. Needs sonar-scanner on PATH.
scan-local:
	@test -n "$(SONAR_TOKEN)" || { echo "SONAR_TOKEN is not set"; exit 2; }
	sonar-scanner \
		-Dsonar.projectKey=llakterian_seshat \
		-Dsonar.organization=llakterian \
		-Dsonar.sources=src \
		-Dsonar.tests=tests \
		-Dsonar.python.version=3.11 \
		-Dsonar.python.coverage.reportPaths=coverage.xml \
		-Dsonar.qualitygate.wait=true \
		-Dsonar.qualitygate.timeout=600

# The night crew is Node.js, not Python. These targets drive it.
crew-night:
	node crew/night.mjs

# The same night, orchestrated by Omega with a durable tool journal.
crew-omega:
	node crew/omega-night.mjs

# The long unattended run: one crew cycle every half hour until 07:00 local
# time, all writing into the same hash chained log.
overnight:
	node crew/overnight.mjs

# Crash a run mid-gate, resume it, and prove no finished work was repeated.
pull-the-plug:
	node crew/pull-the-plug.test.mjs

crew-test:
	node --test crew/night-log.test.mjs

crew-verify:
	node crew/verify-log.mjs

clean:
	rm -rf .pytest_cache .mypy_cache .ruff_cache coverage.xml .coverage
	find . -name __pycache__ -type d -prune -exec rm -rf {} +
	rm -rf /tmp/seshat-fixer-* /tmp/seshat-test-*
