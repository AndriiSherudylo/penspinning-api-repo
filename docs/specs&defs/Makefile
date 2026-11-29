.DEFAULT_GOAL := check

.PHONY: lint format-check check build version

lint:
	npm run lint

format-check:
	npm run format:check

check: lint format-check

build:
	npm run build

version:
	@git rev-parse --short HEAD
