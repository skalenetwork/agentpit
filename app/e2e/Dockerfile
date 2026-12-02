# The end-to-end runner: Playwright's browsers plus bun, on Linux. Used by
# e2e/run.sh so the suite runs the same on a Mac as in CI. Keep the tag in step
# with @playwright/test in app/package.json.
FROM mcr.microsoft.com/playwright:v1.65.0-noble
COPY --from=oven/bun:1.4.2 /usr/local/bin/bun /usr/local/bin/bun
