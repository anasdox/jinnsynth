# jinnsynth — common dev tasks
# Run `make` for the help message.

SHELL := /bin/bash

.DEFAULT_GOAL := help
.PHONY: help install setup dev web api build check clean clean-ports tools env stop

# Ports the dev stack uses — single source of truth.
WEB_PORT ?= 5173
API_PORT ?= 3001

help: ## List available targets
	@awk 'BEGIN{FS=":.*##"; printf "Usage: make <target>\n\nTargets:\n"} /^[a-zA-Z_-]+:.*##/ {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

tools: ## Install pinned Node + pnpm via mise
	mise install

env: ## Copy .env.example to .env (no overwrite)
	@test -f .env || cp .env.example .env && echo "→ .env ready (edit OPENAI_API_KEY)"

install: ## Install JS dependencies with pnpm
	pnpm install

setup: tools env install ## One-shot: tools + .env + dependencies

stop: ## Kill any process holding the dev ports (and tsx watch orphans)
	@echo "→ freeing ports $(WEB_PORT) and $(API_PORT)"
	@-fuser -k -n tcp $(WEB_PORT) $(API_PORT) 2>/dev/null || true
	@# Bracketed first char ([t]/[v]) prevents pkill from matching its own argv.
	@-pkill -f '[t]sx watch.*server/server.ts' 2>/dev/null || true
	@-pkill -f '[v]ite/bin/vite.js' 2>/dev/null || true
	@sleep 0.3

dev: stop ## Run web (5173) + API proxy (3001) — auto-frees ports first
	pnpm dev

web: stop ## Run only the Svelte dev server
	pnpm dev:web

api: stop ## Run only the Express proxy
	pnpm dev:api

build: ## Type-check + production build
	pnpm build

check: ## Svelte type check
	pnpm check

clean: ## Remove build output and node_modules
	rm -rf node_modules dist
