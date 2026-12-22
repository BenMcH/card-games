# Browser smoke tests

Install test dependencies and Chromium, then run the suite from the repository root. The suite serves the project from a local `/card-games/` path to exercise the same relative URLs used on GitHub Pages.

```sh
npm ci --prefix tests
npx --prefix tests playwright-core install chromium
npm test --prefix tests
```

Set `PLAY_URL` to test a running server or published site. Set `CHROMIUM_EXECUTABLE` to use a compatible Chromium binary already installed on your machine. The tests use isolated browser contexts and do not change a player's existing saves.
