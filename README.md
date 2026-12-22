# Card Table

Eight classic card games in a mobile-friendly, ad-free browser app. Play Klondike Solitaire, Spider Solitaire, FreeCell, Pyramid, or TriPeaks on your own, or play Crazy Eights, Hearts, and Gin Rummy against computer opponents. Each game has a rules guide in the game toolbar.

The app saves your current deals on this device. You can add it to your home screen and play offline after your first online visit finishes loading. It has no advertising, accounts, analytics, external assets, or backend.

## Development

Run `npm start` from the repository root and open `http://localhost:8080`. The app uses native HTML, CSS, and JavaScript modules. It deploys directly from the `main` branch root on GitHub Pages. When adding required offline assets, update the file list and cache version in `sw.js`.

See [browser smoke tests](tests/README.md) for instructions on checking gameplay, saves, accessibility, and offline play.
