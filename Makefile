.PHONY: help dev test typecheck deploy migrate-local

help:
	@echo "make dev            run the Worker locally"
	@echo "make test           run the tests"
	@echo "make typecheck      check types"
	@echo "make deploy         deploy and apply remote migrations"
	@echo "make migrate-local  apply migrations to the local database"

dev:
	npm run dev

test:
	npm test

typecheck:
	npm run typecheck

deploy:
	npm run deploy

migrate-local:
	npm run migrate-local
