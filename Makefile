.PHONY: all install test lint typecheck scan crew

all: lint typecheck test

install:
	pip install -e ".[dev]"

test:
	pytest

lint:
	ruff check src tests

typecheck:
	mypy src

scan:
	sonar-scanner

crew:
	python -m seshat.crew
