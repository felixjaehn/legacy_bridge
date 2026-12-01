# Publish preparation commands

Run these commands once before submission to set the GitHub repository metadata. They are display-only here; run
them manually.

## 1. Set repository description

```bash
gh repo edit felixjaehn/legacy_bridge --description "Turn any legacy interface (SAP OData, WSDL, RFC/BAPI, COBOL) into a guarded, audited MCP server. Kiroween 2026 – Skeleton Crew."
```

## 2. Set topics

```bash
gh repo edit felixjaehn/legacy_bridge --add-topic kiroween --add-topic mcp --add-topic sap --add-topic skeleton-crew --add-topic kiro --add-topic legacy-integration --add-topic cedar --add-topic audit-log
```

## 3. Make repository public

```bash
gh repo edit felixjaehn/legacy_bridge --visibility public
```

## 4. Push note

Repo was already pushed with `--force-with-lease` on 2026-12-01. No further push needed unless new commits are
added. If new commits exist, push with:

```bash
git push origin main
```
