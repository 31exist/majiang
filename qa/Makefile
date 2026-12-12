GO ?= go
GOFMT ?= $(if $(findstring /,$(GO)),$(dir $(GO))gofmt,gofmt)
GOPATH ?= $(abspath ../.local-data/go)
GOCACHE ?= $(abspath ../.local-data/go-build)
GOMODCACHE ?= $(abspath ../.local-data/go-mod)
export GOPATH GOCACHE GOMODCACHE
SOURCES := $(shell find . -name '*.go' -type f -not -path './vendor/*')
.PHONY: fmt-check check integration setup
fmt-check:
	@test -z "$$($(GOFMT) -l $(SOURCES))" || ($(GOFMT) -l $(SOURCES); exit 1)
check: fmt-check
	$(GO) vet ./...
	$(GO) test ./...
integration: fmt-check
	RUN_DB_INTEGRATION=1 $(GO) test -count=1 -v ./scenario
setup:
	RUN_DB_INTEGRATION=1 $(GO) run ./cmd/setup
