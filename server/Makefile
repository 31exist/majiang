GO ?= go
GOFMT ?= $(if $(findstring /,$(GO)),$(dir $(GO))gofmt,gofmt)
GOPATH ?= $(abspath ../.local-data/go)
GOCACHE ?= $(abspath ../.local-data/go-build)
GOMODCACHE ?= $(abspath ../.local-data/go-mod)
export GOPATH GOCACHE GOMODCACHE
SOURCES := $(shell find . -name '*.go' -type f -not -path './vendor/*')
.PHONY: fmt fmt-check lint test build check run
fmt:
	$(GOFMT) -w $(SOURCES)
fmt-check:
	@test -z "$$($(GOFMT) -l $(SOURCES))" || ($(GOFMT) -l $(SOURCES); exit 1)
lint: fmt-check
	$(GO) vet ./...
test: fmt-check
	$(GO) test ./...
build: fmt-check
	$(GO) build ./...
check: lint test build
run:
	$(GO) run .
