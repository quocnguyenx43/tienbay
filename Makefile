.PHONY: help dev test smoke typecheck keys deploy migrate-local

help:
	@echo "make dev            run the Worker locally"
	@echo "make test           run the tests"
	@echo "make smoke          send test messages to the running local app"
	@echo "make typecheck      check types"
	@echo "make keys           create .dev.vars.production with new random keys"
	@echo "make deploy         deploy with the keys in .dev.vars.production and apply remote migrations"
	@echo "make migrate-local  apply migrations to the local database"

dev:
	npm run dev

test:
	npm test

smoke:
	node scripts/smoke-local.mjs

typecheck:
	npm run typecheck

# Refuses to replace the file, because new keys disconnect the iPhone and the AI agents.
keys:
	@test ! -e .dev.vars.production || { echo ".dev.vars.production already exists"; exit 1; }
	@umask 077; sed -e "s/^INGEST_KEY=.*/INGEST_KEY=$$(openssl rand -hex 32)/" \
		-e "s/^MCP_KEY=.*/MCP_KEY=$$(openssl rand -hex 32)/" .dev.vars.example > .dev.vars.production
	@echo "Created .dev.vars.production. Save both keys in your password manager."

# Without the file, the live Worker keeps the keys it has.
deploy:
	npx cf deploy $(if $(wildcard .dev.vars.production),--secrets-file .dev.vars.production)
	npx wrangler d1 migrations apply DB --remote

migrate-local:
	npm run migrate-local
